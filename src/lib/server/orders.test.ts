import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteRequest } from './store';

// The ordering rules for outside AI agents, with an in-memory store and the email and calendar calls captured.

vi.mock('$app/env/private', () => ({ SESSION_SECRET: 'test-secret' }));

const rows: QuoteRequest[] = [];
vi.mock('./store', async () => {
	const { createHash, randomBytes, randomUUID } = await import('node:crypto');
	const hash = (t: string) => createHash('sha256').update(t).digest('hex');
	return {
		hashToken: hash,
		newToken: () => randomBytes(24).toString('base64url'),
		saveRequest: async (input: Record<string, unknown>, opts: { manageToken?: string; id?: string } = {}) => {
			const manageToken = opts.manageToken ?? randomBytes(24).toString('base64url');
			const record = { ...input, id: opts.id ?? randomUUID(), created_at: new Date().toISOString(), status: input.status ?? 'new', manage_hash: hash(manageToken) };
			rows.push(record as QuoteRequest);
			return { record, manageToken };
		},
		updateRequest: async (id: string, fields: Partial<QuoteRequest>, change?: { by: string; who?: string; what: string }) => {
			const row = rows.find((r) => r.id === id)!;
			Object.assign(row, fields);
			if (change) row.history = [...(row.history ?? []), { at: new Date().toISOString(), ...change } as NonNullable<QuoteRequest['history']>[number]];
		},
		getRequestByManageToken: async (t: string) => rows.find((r) => r.manage_hash === hash(t)) ?? null,
		getRequestByConfirmToken: async (t: string) => rows.find((r) => r.confirm_hash === hash(t)) ?? null,
		listRequestsByIdempotencyKey: async (k: string) => rows.filter((r) => r.idempotency_key === k),
		listRequestsByEmail: async (e: string) => rows.filter((r) => r.email === e)
	};
});

const sent = { agentRequest: [] as { confirmToken: string; manageToken: string }[], newRequest: [] as { id: string; manageToken: string }[], owner: [] as string[], declined: [] as string[], change: [] as { change: string; tellOwner: boolean }[] };
vi.mock('./email', () => ({
	notifyAgentRequest: async (_r: QuoteRequest, _o: string, confirmToken: string, manageToken: string) => {
		sent.agentRequest.push({ confirmToken, manageToken });
	},
	notifyNewRequest: async (r: QuoteRequest, _o: string, manageToken: string) => {
		sent.newRequest.push({ id: r.id, manageToken });
	},
	notifyOwnerOfDecline: async (r: QuoteRequest) => {
		sent.declined.push(r.id);
	},
	notifyOwnerOfRequest: async (r: QuoteRequest) => {
		sent.owner.push(r.id);
	},
	notifyCustomerChange: async (_r: QuoteRequest, _o: string, change: string, opts: { tellOwner?: boolean } = {}) => {
		sent.change.push({ change, tellOwner: opts.tellOwner ?? true });
	}
}));
const synced: string[] = [];
vi.mock('./calendar', () => ({
	syncEvent: async (r: QuoteRequest) => {
		synced.push(`${r.id}:${r.status}`);
		return null;
	}
}));

const orders = await import('./orders');
const { sign } = await import('./agent-secrets');
const { computeQuote } = await import('#lib/pricing.ts');
const { addDaysIso, todayIso } = await import('#lib/validation.ts');

const ctx = { origin: 'https://lesspane.test', client: 'test-agent/1.0' };
const day = addDaysIso(todayIso(), 5);
const booking = (extra: Record<string, unknown> = {}) => ({
	quote_id: orders.quote({ package: 'family' }).quote_id,
	preferred_date: day,
	preferred_window: 'morning',
	email: 'pat@example.com',
	zip: '21601',
	agent: 'Claude, Anthropic',
	approved_by_customer: true,
	...extra
});
const refusal = async (p: Promise<unknown>) => {
	try {
		await p;
	} catch (e) {
		if (e instanceof orders.OrderError) return { status: e.status, code: e.code, details: e.details };
		throw e;
	}
	throw new Error('expected a refusal');
};

beforeEach(() => {
	rows.length = 0;
	sent.agentRequest.length = sent.newRequest.length = sent.owner.length = sent.declined.length = sent.change.length = 0;
	synced.length = 0;
});

describe('quotes', () => {
	it('price a package with the site’s own pricing', () => {
		const q = orders.quote({ package: 'family' });
		expect(q.total).toBe(computeQuote({ windows: 24, stories: 2, service: 'exterior', addons: [] }).total);
		expect(q.quote_id).toMatch(/^[\w-]+\.[\w-]+$/);
	});

	it('refuse bad input with field errors', async () => {
		expect(await refusal(Promise.resolve().then(() => orders.quote({ windows: 0, stories: 2 })))).toMatchObject({ status: 400, code: 'invalid_input' });
		expect(await refusal(Promise.resolve().then(() => orders.quote({ package: 'castle' })))).toMatchObject({ status: 400 });
	});

	it('cannot be edited, replayed after expiry, or used at an old price', async () => {
		const [body, sig] = orders.quote({ package: 'family' }).quote_id.split('.');
		const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), p: 1 })).toString('base64url');
		expect(await refusal(orders.requestBooking(booking({ quote_id: `${edited}.${sig}` }), ctx))).toMatchObject({ code: 'invalid_quote' });

		const expired = sign('quote', { w: 24, s: 2, sv: 'exterior', a: [], p: 210, e: Date.now() - 1 });
		expect(await refusal(orders.requestBooking(booking({ quote_id: expired }), ctx))).toMatchObject({ status: 410, code: 'quote_expired' });

		const oldPrice = sign('quote', { w: 24, s: 2, sv: 'exterior', a: [], p: 99, e: Date.now() + 60_000 });
		const r = await refusal(orders.requestBooking(booking({ quote_id: oldPrice }), ctx));
		expect(r).toMatchObject({ status: 409, code: 'price_changed' });
		expect((r.details?.new_quote as { total: number }).total).toBe(210);
	});
});

describe('an agent’s booking request', () => {
	it('needs the person’s approval and the agent’s name', async () => {
		expect(await refusal(orders.requestBooking(booking({ approved_by_customer: false }), ctx))).toMatchObject({ code: 'not_approved' });
		expect(await refusal(orders.requestBooking(booking({ agent: '' }), ctx))).toMatchObject({ code: 'invalid_input' });
		expect(rows).toHaveLength(0);
	});

	it('uses the website’s validation', async () => {
		const r = await refusal(orders.requestBooking(booking({ zip: '21201', preferred_date: '2020-01-01', email: 'nope' }), ctx));
		expect(Object.keys((r.details?.fields as object) ?? {}).sort()).toEqual(['email', 'preferred_date', 'zip']);
	});

	it('waits for the customer, off the calendar, and emails them a confirm link the agent never sees', async () => {
		const res = await orders.requestBooking(booking(), ctx);
		expect(res).toMatchObject({ status: 'awaiting_customer', total: 210, repeated: false, demo: true });
		expect(rows[0]).toMatchObject({ source: 'agent', agent_name: 'Claude, Anthropic', agent_client: 'test-agent/1.0', quoted_price: 210 });
		expect(sent.agentRequest).toHaveLength(1);
		expect(sent.agentRequest[0].manageToken).toBe(res.booking_token);
		expect(JSON.stringify(res)).not.toContain(sent.agentRequest[0].confirmToken);
		expect(synced).toEqual([]);
		expect(sent.owner).toEqual([]);
	});

	it('refuses a date on another weekday than the person asked for, and spells out the day', async () => {
		const weekday = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' });
		const other = weekday === 'Monday' ? 'Tuesday' : 'Monday';
		const r = await refusal(orders.requestBooking(booking({ preferred_weekday: other }), ctx));
		expect(r).toMatchObject({ status: 400, code: 'weekday_mismatch' });
		expect(rows).toHaveLength(0);
		const ok = await orders.requestBooking(booking({ preferred_weekday: weekday }), ctx);
		expect(ok.day_text.startsWith(`${weekday}, `)).toBe(true);
	});

	it('returns the same booking for a retry: same request_id and same quote_id', async () => {
		const args = booking({ request_id: 'req-12345678' });
		const a = await orders.requestBooking(args, ctx);
		const b = await orders.requestBooking(args, ctx);
		expect(b).toMatchObject({ booking_token: a.booking_token, repeated: true });
		expect(rows).toHaveLength(1);
		expect(await refusal(orders.requestBooking({ ...args, email: 'sam@example.com' }, ctx))).toMatchObject({ status: 422, code: 'request_id_reused' });
	});

	it('never hands out a booking to someone who only guessed its request_id', async () => {
		// Models make up readable keys ("booking_20261201_easton_cottage_1"), so two requests can share one.
		const a = await orders.requestBooking(booking({ request_id: 'booking_20261201_easton_cottage_1' }), ctx);
		const b = await orders.requestBooking(booking({ request_id: 'booking_20261201_easton_cottage_1', quote_id: orders.quote({ package: 'cottage' }).quote_id }), ctx);
		expect(b.repeated).toBe(false);
		expect(b.booking_token).not.toBe(a.booking_token);
		expect(rows).toHaveLength(2);
	});

	it('caps open requests per email', async () => {
		for (let i = 0; i < 3; i++) await orders.requestBooking(booking(), ctx);
		expect(await refusal(orders.requestBooking(booking(), ctx))).toMatchObject({ status: 429, code: 'too_many_open_requests' });
	});
});

describe('the customer’s answer', () => {
	it('confirming makes it a new request for the owner, with an alert and a calendar event', async () => {
		const res = await orders.requestBooking(booking(), ctx);
		const r = await orders.confirmByCustomer(sent.agentRequest[0].confirmToken, ctx.origin);
		expect(r?.status).toBe('new');
		expect(sent.owner).toEqual([rows[0].id]);
		expect(synced).toEqual([`${rows[0].id}:new`]);
		expect((await orders.getBooking(res.booking_token, ctx.origin)).status).toBe('new');
		// A second click changes nothing.
		await orders.confirmByCustomer(sent.agentRequest[0].confirmToken, ctx.origin);
		expect(sent.owner).toHaveLength(1);
	});

	it('declining cancels it, and the owner hears it was declined but gets no new-request alert', async () => {
		await orders.requestBooking(booking(), ctx);
		const r = await orders.declineByCustomer(sent.agentRequest[0].confirmToken, ctx.origin);
		expect(r).toMatchObject({ status: 'cancelled', cancel_reason: 'declined' });
		expect(sent.owner).toEqual([]);
		expect(sent.declined).toEqual([r!.id]);
	});

	it('no answer in time and it lapses', async () => {
		const res = await orders.requestBooking(booking(), ctx);
		const later = new Date(Date.now() + 49 * 3600_000);
		expect(await orders.confirmByCustomer(sent.agentRequest[0].confirmToken, ctx.origin, later)).toMatchObject({ status: 'cancelled', cancel_reason: 'expired' });
		expect((await orders.getBooking(res.booking_token, ctx.origin, later)).status_text).toMatch(/Lapsed/);
		expect(sent.owner).toEqual([]);
	});

	it('a wrong confirm link matches nothing', async () => {
		expect(await orders.confirmByCustomer('x'.repeat(32), ctx.origin)).toBeNull();
	});
});

describe('changes by the agent', () => {
	it('moving a request still awaiting the customer keeps it waiting and leaves the owner alone', async () => {
		const res = await orders.requestBooking(booking(), ctx);
		const moved = await orders.rescheduleBooking(res.booking_token, { preferred_date: addDaysIso(day, 1), preferred_window: 'afternoon' }, ctx.origin);
		expect(moved).toMatchObject({ status: 'awaiting_customer', preferred_window: 'afternoon' });
		expect(sent.change).toEqual([{ change: 'rescheduled', tellOwner: false }]);
		expect(synced).toEqual([]);
	});

	it('cancelling a confirmed request tells the owner and clears the calendar', async () => {
		const res = await orders.requestBooking(booking(), ctx);
		await orders.confirmByCustomer(sent.agentRequest[0].confirmToken, ctx.origin);
		const c = await orders.cancelBooking(res.booking_token, ctx.origin);
		expect(c.status).toBe('cancelled');
		expect(sent.change.at(-1)).toEqual({ change: 'cancelled', tellOwner: true });
		expect(synced.at(-1)).toBe(`${rows[0].id}:cancelled`);
		expect(await refusal(orders.cancelBooking(res.booking_token, ctx.origin))).toMatchObject({ status: 409, code: 'not_changeable' });
	});

	it('an unknown token is not found', async () => {
		expect(await refusal(orders.getBooking('y'.repeat(32), ctx.origin))).toMatchObject({ status: 404 });
	});
});

// ---------- The endpoints agents call ----------

const mcp = await import('../../routes/mcp/+server.ts');
const api = await import('../../routes/api/v1/[...path]/+server.ts');
const openapi = await import('../../routes/openapi.json/+server.ts');

type Handler = (event: never) => Promise<Response> | Response;
let ip = 0;
const call = (handler: Handler, url: string, init: RequestInit = {}, params: Record<string, string> = {}) => {
	const request = new Request(url, init);
	return handler({ request, url: new URL(url), params, getClientAddress: () => `203.0.113.${++ip % 250}` } as never);
};
const rpc = async (body: object) =>
	call(mcp.POST as Handler, 'https://lesspane.test/mcp', {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
		body: JSON.stringify({ jsonrpc: '2.0', ...body })
	});

describe('the change history', () => {
	const whats = (id: string) => (rows.find((r) => r.id === id)!.history ?? []).map((h) => `${h.by}: ${h.what}`);

	it('names the customer for a confirmation, and LessPane for a lapse', async () => {
		const a = await orders.requestBooking(booking(), ctx);
		const id = rows[rows.length - 1].id;
		await orders.confirmByCustomer(sent.agentRequest[sent.agentRequest.length - 1].confirmToken, ctx.origin);
		expect(whats(id)).toEqual(["customer: Confirmed the assistant's request from their email"]);
		expect(a.status).toBe('awaiting_customer');

		await orders.requestBooking(booking({ email: 'late@example.com' }), ctx);
		const stale = rows[rows.length - 1];
		await orders.expireIfStale(stale, new Date(Date.now() + 49 * 3_600_000));
		expect(whats(stale.id)[0]).toMatch(/^system: Lapsed/);
	});

	it('tells an agent holding the token apart from the customer on their own link', async () => {
		const a = await orders.requestBooking(booking({ email: 'mover@example.com' }), ctx);
		const id = rows[rows.length - 1].id;
		await orders.rescheduleBooking(a.booking_token, { preferred_date: addDaysIso(day, 1), preferred_window: 'afternoon' }, ctx.origin, new Date(), { by: 'agent', who: ctx.client });
		await orders.cancelBooking(a.booking_token, ctx.origin);
		const h = rows.find((r) => r.id === id)!.history!;
		expect(h.map((x) => x.by)).toEqual(['agent', 'customer']);
		expect(h[0].who).toBe(ctx.client);
		expect(h[0].what).toContain('by an AI agent holding the booking token');
		expect(h[1].what).toBe('Cancelled from their private link');
	});
});

describe('the MCP server', () => {
	it('initializes, lists the tools and answers ping', async () => {
		const init = await (await rpc({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })).json();
		expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'lesspane' } });
		expect(init.result.instructions).toContain('get_quote');
		expect((await rpc({ method: 'notifications/initialized' })).status).toBe(202);
		const list = await (await rpc({ id: 2, method: 'tools/list' })).json();
		expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
			'get_business_info',
			'check_service_area',
			'get_quote',
			'request_booking',
			'get_booking',
			'reschedule_booking',
			'cancel_booking',
			'list_my_bookings'
		]);
		expect((await (await rpc({ id: 3, method: 'ping' })).json()).result).toEqual({});
	});

	it('runs a tool, and returns a refusal as a tool error the model can read', async () => {
		const ok = await (await rpc({ id: 4, method: 'tools/call', params: { name: 'get_quote', arguments: { package: 'cottage' } } })).json();
		expect(ok.result.isError).toBe(false);
		expect(ok.result.structuredContent.total).toBe(120);
		const bad = await (await rpc({ id: 5, method: 'tools/call', params: { name: 'request_booking', arguments: { agent: 'x' } } })).json();
		expect(bad.result.isError).toBe(true);
		expect(bad.result.structuredContent.error.code).toBe('not_approved');
	});

	it('rejects what it does not speak', async () => {
		expect((await (await rpc({ id: 6, method: 'resources/list' })).json()).error.code).toBe(-32601);
		expect((await (await rpc({ id: 7, method: 'tools/call', params: { name: 'nope' } })).json()).error.code).toBe(-32602);
		expect((await call(mcp.GET as Handler, 'https://lesspane.test/mcp')).status).toBe(405);
	});
});

describe('an agent whose person signed in (OAuth)', () => {
	const oauthLib = import('./oauth.ts');
	/** A real access token for this address, made the way the token endpoint makes one. */
	async function tokenFor(email: string, origin = 'https://lesspane.test') {
		const { createHash } = await import('node:crypto');
		const o = await oauthLib;
		const redirect = 'https://assistant.example/cb';
		const verifier = 'v'.repeat(50);
		const client = o.registerClient({ client_name: 'Test Assistant', redirect_uris: [redirect] }).client_id;
		const req = o.readAuthRequest(
			new URLSearchParams({ client_id: client, redirect_uri: redirect, response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }),
			origin
		);
		const code = new URL(o.approve(o.readApproval(o.approvalToken(req, email, 'browser-1'))!)).searchParams.get('code')!;
		const form = new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client, code_verifier: verifier });
		return (await o.exchangeCode(form, origin, async () => true)).access_token;
	}
	const signedRpc = (token: string, body: object) =>
		call(mcp.POST as Handler, 'https://lesspane.test/mcp', {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
			body: JSON.stringify({ jsonrpc: '2.0', ...body })
		});
	const verified = { ...ctx, verified: { email: 'pat@example.com', client: 'Test Assistant' } };

	it('books for the signed-in address, with or without sending it, and skips the emailed confirmation', async () => {
		const { email: _e, ...noEmail } = booking();
		const made = await orders.requestBooking(noEmail, verified);
		expect(made.status).toBe('new');
		expect(made).not.toHaveProperty('confirm_by');
		expect(made.next_step).toContain('no confirmation email to answer');
		expect(rows[0]).toMatchObject({ email: 'pat@example.com', agent_verified: true, status: 'new', source: 'agent' });
		// No confirm link exists for it, so nothing can "confirm" or "decline" it later.
		expect(rows[0].confirm_hash).toBeUndefined();
		expect(sent.agentRequest).toHaveLength(0);
		// The customer and the owner hear at once, with the same private link the agent got, and the calendar follows.
		expect(sent.newRequest).toEqual([{ id: rows[0].id, manageToken: made.booking_token }]);
		expect(synced).toEqual([`${rows[0].id}:new`]);
		await orders.requestBooking(booking({ email: 'Pat@Example.com' }), verified);
		expect(rows).toHaveLength(2);
	});

	it('everyone who is not signed in still waits for the emailed confirmation', async () => {
		const made = await orders.requestBooking(booking(), ctx);
		expect(made.status).toBe('awaiting_customer');
		expect(rows[0].confirm_hash).toBeTruthy();
		expect(sent.agentRequest).toHaveLength(1);
		expect(sent.newRequest).toEqual([]);
		expect(synced).toEqual([]);
	});

	it('a signed-in retry with the same request_id books once and tells the customer once', async () => {
		const b = booking({ request_id: 'retry-abcdefgh' });
		const first = await orders.requestBooking(b, verified);
		const again = await orders.requestBooking(b, verified);
		expect(again).toMatchObject({ repeated: true, status: 'new', booking_token: first.booking_token });
		expect(rows).toHaveLength(1);
		expect(sent.newRequest).toHaveLength(1);
	});

	it('signing in does not lift the limit on open requests for one address', async () => {
		const { agents } = await import('#lib/config.ts');
		for (let i = 0; i < agents.openRequestsPerEmail; i++) await orders.requestBooking(booking(), verified);
		expect(await refusal(orders.requestBooking(booking(), verified))).toMatchObject({ status: 429, code: 'too_many_open_requests' });
	});

	it('over MCP: a real token books straight in; the same call without one waits', async () => {
		const args = (extra = {}) => ({ id: 9, method: 'tools/call', params: { name: 'request_booking', arguments: { ...booking(), ...extra } } });
		const signed = (await (await signedRpc(await tokenFor('pat@example.com'), args())).json()).result.structuredContent;
		expect(signed.status).toBe('new');
		const anonymous = (await (await rpc(args())).json()).result.structuredContent;
		expect(anonymous.status).toBe('awaiting_customer');
		const wrong = await (await signedRpc(await tokenFor('pat@example.com'), args({ email: 'else@example.com' }))).json();
		expect(JSON.stringify(wrong)).toContain('email_mismatch');
		expect(rows.map((r) => r.status)).toEqual(['new', 'awaiting_customer']);
	});

	it('refuses to book for any other address', async () => {
		expect(await refusal(orders.requestBooking(booking({ email: 'someone.else@example.com' }), verified))).toMatchObject({ status: 403, code: 'email_mismatch' });
		expect(rows).toHaveLength(0);
	});

	it('an anonymous agent is not marked as signed in', async () => {
		await orders.requestBooking(booking(), ctx);
		expect(rows[0].agent_verified).toBeUndefined();
	});

	it('lists only that address’s bookings: a token for the agent’s own, none for one made on the website', async () => {
		const mine = await orders.requestBooking(booking(), verified);
		await orders.requestBooking(booking({ email: 'other@example.com' }), ctx);
		rows.push({ ...rows[0], id: 'web-1', source: 'web', status: 'confirmed', created_at: '2026-01-01T00:00:00.000Z', manage_hash: 'h' } as QuoteRequest);
		const list = await orders.listMyBookings(verified);
		expect(list.email).toBe('pat@example.com');
		expect(list.bookings).toHaveLength(2);
		expect(list.bookings[0]).toMatchObject({ booking_token: mine.booking_token, status: 'new' });
		expect(list.bookings[1]).toMatchObject({ booking_token: null, status: 'confirmed' });
		expect(list.bookings[1]).not.toHaveProperty('manage_url');
		expect(JSON.stringify(list)).not.toContain('other@example.com');
	});

	it('over MCP: no token gets a 401 that points at the sign-in metadata; a token gets the list', async () => {
		const anonymous = await rpc({ id: 1, method: 'tools/call', params: { name: 'list_my_bookings', arguments: {} } });
		expect(anonymous.status).toBe(401);
		expect(anonymous.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://lesspane.test/.well-known/oauth-protected-resource", scope="bookings"');

		await orders.requestBooking(booking(), ctx);
		const signed = await signedRpc(await tokenFor('pat@example.com'), { id: 2, method: 'tools/call', params: { name: 'list_my_bookings', arguments: {} } });
		expect(signed.status).toBe(200);
		const out = (await signed.json()).result.structuredContent;
		expect(out.bookings).toHaveLength(1);
		const empty = await signedRpc(await tokenFor('nobody@example.com'), { id: 3, method: 'tools/call', params: { name: 'list_my_bookings', arguments: {} } });
		expect((await empty.json()).result.structuredContent.bookings).toEqual([]);
	});

	it('a bad token is refused outright, even for a tool that needs none, and so is a token made for another site', async () => {
		for (const token of ['garbage', await tokenFor('pat@example.com', 'https://other.example')]) {
			const r = await signedRpc(token, { id: 1, method: 'tools/call', params: { name: 'get_quote', arguments: { package: 'cottage' } } });
			expect(r.status).toBe(401);
			expect(r.headers.get('www-authenticate')).toContain('error="invalid_token"');
		}
		const api401 = await call(api.GET as Handler, 'https://lesspane.test/api/v1/bookings', {}, { path: 'bookings' });
		expect(api401.status).toBe(401);
		const apiOk = await call(api.GET as Handler, 'https://lesspane.test/api/v1/bookings', { headers: { authorization: `Bearer ${await tokenFor('pat@example.com')}` } }, { path: 'bookings' });
		expect(apiOk.status).toBe(200);
	});

	it('the anonymous door still works with no Authorization header', async () => {
		const ok = await (await rpc({ id: 4, method: 'tools/call', params: { name: 'get_quote', arguments: { package: 'cottage' } } })).json();
		expect(ok.result.isError).toBe(false);
	});
});

describe('the HTTP API', () => {
	const post = (path: string, body: object, headers: Record<string, string> = {}) =>
		call(api.POST as Handler, `https://lesspane.test/api/v1/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }, { path });

	it('quotes, books with an Idempotency-Key, and reads the booking back', async () => {
		const q = await (await post('quotes', { package: 'family' })).json();
		const first = await post('bookings', { ...booking(), quote_id: q.quote_id }, { 'idempotency-key': 'key-abcdefgh' });
		expect(first.status).toBe(201);
		const again = await post('bookings', { ...booking(), quote_id: q.quote_id }, { 'idempotency-key': 'key-abcdefgh' });
		expect(again.status).toBe(200);
		const { booking_token } = await first.json();
		const got = await call(api.GET as Handler, `https://lesspane.test/api/v1/bookings/${booking_token}`, {}, { path: `bookings/${booking_token}` });
		expect((await got.json()).status).toBe('awaiting_customer');
		expect(rows).toHaveLength(1);
	});

	it('answers refusals with 4xx and an error code, never 200', async () => {
		const r = await post('bookings', { ...booking(), approved_by_customer: false });
		expect(r.status).toBe(400);
		expect((await r.json()).error.code).toBe('not_approved');
		const area = await call(api.GET as Handler, 'https://lesspane.test/api/v1/service-area?zip=21201', {}, { path: 'service-area' });
		expect(await area.json()).toMatchObject({ served: false });
		expect((await post('nowhere', {})).status).toBe(404);
	});

	it('is described by an OpenAPI document with one operation per tool', async () => {
		const doc = await (await call(openapi.GET as Handler, 'https://lesspane.test/openapi.json')).json();
		const ops = Object.values(doc.paths as Record<string, Record<string, { operationId: string }>>).flatMap((p) => Object.values(p).map((o) => o.operationId));
		expect(ops.sort()).toEqual(['cancel_booking', 'check_service_area', 'get_booking', 'get_business_info', 'get_quote', 'list_my_bookings', 'request_booking', 'reschedule_booking']);
	});
});
