import { describe, expect, it } from 'vitest';
import {
	agentMay,
	auditLine,
	bearerToken,
	claimsBearer,
	crewMayFinish,
	crewView,
	crewVisits,
	emailList,
	maskForAgent,
	mayUseCrewPage,
	principalFor,
	wwwAuthenticate
} from './admin-access';
import { sampleRequests } from './demo';
import type { QuoteRequest } from './store';

const AGENT = 'lesspane-agent@lesspane.iam.gserviceaccount.com';

describe('principalFor', () => {
	it('lets in listed owners and agents, case-insensitively, and nobody else', () => {
		expect(principalFor('Eire@Example.com', 'eire@example.com, x@y.z', AGENT)).toEqual({ kind: 'owner', email: 'eire@example.com' });
		expect(principalFor(AGENT.toUpperCase(), 'eire@example.com', AGENT)).toEqual({ kind: 'agent', email: AGENT });
		expect(principalFor('someone@example.com', 'eire@example.com', AGENT)).toBeNull();
		expect(principalFor('eire@example.com', undefined, undefined)).toBeNull();
	});

	it('keeps an address on both lists an agent: the agent list only ever narrows', () => {
		expect(principalFor(AGENT, AGENT, AGENT)?.kind).toBe('agent');
	});

	it('ignores empty entries', () => {
		expect(emailList(' a@b.co, ,B@c.co,')).toEqual(['a@b.co', 'b@c.co']);
		expect(principalFor('', ',', ',')).toBeNull();
	});
});

describe('agentMay', () => {
	it.each([
		['GET', '/admin'],
		['GET', '/admin/tests'],
		['GET', '/admin/api/requests'],
		['GET', '/admin/tests/shot/run1/3'],
		['HEAD', '/admin/api/whoami'],
		['POST', '/admin/tests/run'],
		['post', '/admin/tests/run'],
		['POST', '/admin/api/test-email']
	])('allows %s %s', (method, path) => expect(agentMay(method, path)).toBe(true));

	it.each([
		['POST', '/admin'], // the status and checked form actions (POST /admin?/status)
		['POST', '/admin/api/requests'],
		['POST', '/admin/tests/run/'],
		['PUT', '/admin/api/test-email'],
		['PUT', '/admin/tests/run'],
		['DELETE', '/admin/api/requests'],
		['PATCH', '/admin'],
		['GET', '/administrator'],
		['GET', '/api/v1/quote']
	])('refuses %s %s', (method, path) => expect(agentMay(method, path)).toBe(false));
});

describe('bearerToken', () => {
	const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln-_';

	it('reads a bearer token, whatever the case of the scheme', () => {
		expect(bearerToken(`Bearer ${jwt}`)).toBe(jwt);
		expect(bearerToken(`bearer ${jwt}`)).toBe(jwt);
	});

	it('refuses anything that is not exactly one JWT', () => {
		for (const h of [null, '', 'Bearer', `Basic ${jwt}`, `Bearer ${jwt} extra`, 'Bearer a.b', 'Bearer a.b.c.d', 'Bearer a.b.c"', `Bearer${jwt}`]) {
			expect(bearerToken(h)).toBeNull();
		}
	});

	it('notices a bearer claim even when the token is bad, so it is refused rather than ignored', () => {
		expect(claimsBearer('Bearer nonsense')).toBe(true);
		expect(claimsBearer('Basic YTpi')).toBe(false);
		expect(claimsBearer(null)).toBe(false);
	});
});

describe('maskForAgent', () => {
	const request = {
		id: 'r1',
		created_at: '2026-11-29T10:00:00Z',
		address: '12 Harbor Rd, Easton',
		zip: '21601',
		stories: 2,
		window_count: 14,
		service_type: 'exterior',
		add_ons: [],
		quoted_price: 189,
		preferred_date: '2026-12-03',
		preferred_window: 'morning',
		name: 'Helen Park',
		phone: '(410) 555-0182',
		email: 'helen.park@example.com',
		notes: 'Gate code 4411, dog in yard',
		status: 'new',
		manage_hash: 'abc',
		confirm_hash: 'def',
		quote_hash: 'ghi',
		idempotency_key: 'k1'
	} as unknown as QuoteRequest;

	it('masks who the customer is and keeps the job', () => {
		const m = maskForAgent(request);
		expect(m).toMatchObject({ name: 'H…', email: 'h…@example.com', phone: '…82', address: '(hidden)', notes: '(hidden, 27 characters)' });
		expect(m).toMatchObject({ id: 'r1', zip: '21601', window_count: 14, quoted_price: 189, status: 'new', preferred_date: '2026-12-03' });
	});

	it('drops the secrets’ hashes and leaves the original alone', () => {
		const m = maskForAgent(request) as Record<string, unknown>;
		for (const k of ['manage_hash', 'confirm_hash', 'quote_hash', 'idempotency_key']) expect(m).not.toHaveProperty(k);
		expect(request.name).toBe('Helen Park');
		expect(JSON.stringify(m)).not.toMatch(/Helen|Park|555|4411|Harbor/);
	});

	it('leaves empty fields empty', () => {
		const m = maskForAgent({ ...request, phone: '', notes: '', email: '' });
		expect(m).toMatchObject({ phone: '', notes: '', email: '' });
	});
});

describe('wwwAuthenticate', () => {
	it('stays a valid ASCII header value whatever the description holds', () => {
		const value = wwwAuthenticate('insufficient_scope', 'everything else is the owner’s — “really” \\ ok');
		expect(value).toBe('Bearer realm="LessPane admin", error="insufficient_scope", error_description="everything else is the owner\'s  really  ok"');
		expect(() => new Headers({ 'WWW-Authenticate': value })).not.toThrow();
	});
});

describe('auditLine', () => {
	it('is one JSON line Cloud Logging can read, with a severity', () => {
		const line = auditLine({ outcome: 'refused', method: 'POST', path: '/admin', email: AGENT, reason: 'not allowed for agents', status: 403 });
		expect(line).not.toContain('\n');
		expect(JSON.parse(line)).toMatchObject({ severity: 'WARNING', component: 'admin-access', outcome: 'refused', path: '/admin', email: AGENT });
		expect(JSON.parse(auditLine({ outcome: 'allowed', method: 'GET', path: '/admin' })).severity).toBe('NOTICE');
	});
});

describe('the crew', () => {
	const CREW = 'pat@example.com';
	const now = new Date('2026-11-24T15:00:00Z');
	const requests = sampleRequests(now);
	const today = '2026-11-24';
	const tomorrow = '2026-11-25';

	it('is a third kind of user, below owner and never an agent', () => {
		expect(principalFor(CREW, 'eire@example.com', AGENT, CREW)).toEqual({ kind: 'crew', email: CREW });
		expect(principalFor('eire@example.com', 'eire@example.com', AGENT, 'eire@example.com')?.kind).toBe('owner');
		expect(principalFor(AGENT, undefined, AGENT, AGENT)?.kind).toBe('agent');
		expect(principalFor(CREW, 'eire@example.com', AGENT)).toBeNull();
	});

	it('may use the crew page, as may the owner, but not an agent or a stranger', () => {
		expect(mayUseCrewPage({ kind: 'crew', email: CREW })).toBe(true);
		expect(mayUseCrewPage({ kind: 'owner', email: 'eire@example.com' })).toBe(true);
		expect(mayUseCrewPage({ kind: 'agent', email: AGENT })).toBe(false);
		expect(mayUseCrewPage(null)).toBe(false);
	});

	it('sees only confirmed and finished visits for today and tomorrow, mornings first', () => {
		const visits = crewVisits(requests, today, tomorrow);
		expect(visits.map((v) => v.name)).toEqual(['Sam Whitby', 'Morgan Tilghman']);
		expect(visits.every((v) => v.status === 'confirmed' || v.status === 'done')).toBe(true);
	});

	it('still sees a confirmed visit from the last week that nobody marked done', () => {
		const missed = { ...requests.find((r) => r.name === 'Riley Chen')!, preferred_date: '2026-11-22' };
		const old = { ...missed, id: 'old', preferred_date: '2026-11-10' };
		const finished = { ...missed, id: 'fin', status: 'done' as const };
		const visits = crewVisits([...requests.filter((r) => r.name !== 'Riley Chen'), missed, old, finished], today, tomorrow, '2026-11-17');
		expect(visits.map((v) => v.name)).toEqual(['Riley Chen', 'Sam Whitby', 'Morgan Tilghman']);
		expect(crewMayFinish(missed, today)).toBe(true);
	});

	it('sees everything the job needs, and not the email, the source or a secret', () => {
		const full = { ...requests.find((r) => r.name === 'Sam Whitby')!, manage_hash: 'h1', confirm_hash: 'c1', agent_name: 'Some agent' };
		const seen = crewView(full);
		expect(Object.keys(seen).sort()).toEqual(
			['add_ons', 'address', 'id', 'name', 'notes', 'phone', 'preferred_date', 'preferred_window', 'quoted_price', 'service_type', 'status', 'stories', 'window_count', 'zip'].sort()
		);
		expect(seen).toMatchObject({ name: 'Sam Whitby', phone: full.phone, quoted_price: full.quoted_price });
		const text = JSON.stringify(seen);
		expect(text).not.toContain(full.email);
		expect(text).not.toContain('Some agent');
		expect(text).not.toContain('h1');
	});

	it('may finish a confirmed visit once its day has come, and nothing else', () => {
		const byName = (n: string) => requests.find((r) => r.name === n)!;
		expect(crewMayFinish(byName('Sam Whitby'), today)).toBe(true);
		expect(crewMayFinish(byName('Morgan Tilghman'), today)).toBe(false); // tomorrow's
		expect(crewMayFinish(byName('Avery Brooks'), today)).toBe(false); // not confirmed by the owner
		expect(crewMayFinish(byName('Quinn Harper'), today)).toBe(false); // cancelled
		expect(crewMayFinish(null, today)).toBe(false);
	});
});

describe('who marked a visit done', () => {
	it('is masked for an agent like any other person', () => {
		const r = { ...sampleRequests(new Date('2026-11-24T15:00:00Z'))[0], done_at: '2026-11-24T16:00:00Z', done_by: 'pat@example.com' };
		expect(maskForAgent(r).done_by).toBe('p…@example.com');
		expect(maskForAgent({ ...r, done_by: 'owner' }).done_by).toBe('owner');
	});

	it('masks the people in a request’s history, and leaves an AI agent’s own name', () => {
		const r = {
			...sampleRequests(new Date('2026-11-24T15:00:00Z'))[0],
			history: [
				{ at: '2026-11-24T10:00:00Z', by: 'agent' as const, who: 'Claude, Anthropic', what: 'Requested for the customer' },
				{ at: '2026-11-24T11:00:00Z', by: 'owner' as const, who: 'boss@example.com', what: 'Status changed from new to confirmed' },
				{ at: '2026-11-24T16:00:00Z', by: 'crew' as const, who: 'pat@example.com', what: 'Marked done on the crew page' },
				{ at: '2026-11-24T17:00:00Z', by: 'system' as const, what: 'Lapsed' }
			]
		};
		expect(maskForAgent(r).history!.map((h) => h.who)).toEqual(['Claude, Anthropic', 'b…@example.com', 'p…@example.com', undefined]);
		expect(maskForAgent(r).history!.map((h) => h.what)).toEqual(r.history.map((h) => h.what));
	});
});
