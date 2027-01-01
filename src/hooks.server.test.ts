import { beforeEach, describe, expect, it, vi } from 'vitest';

// The request hook: who gets into /admin and /crew, and the security headers every answer carries.
// The allow-list rules themselves are tested in src/lib/server/admin-access.test.ts; this file tests the wiring.

const env = vi.hoisted(() => ({
	ADMIN_PASSWORD: undefined as string | undefined,
	GOOGLE_CLIENT_ID: undefined as string | undefined,
	SESSION_SECRET: 'test-secret' as string | undefined,
	ADMIN_EMAILS: undefined as string | undefined,
	ADMIN_AGENTS: undefined as string | undefined,
	CREW_EMAILS: undefined as string | undefined,
	ADMIN_AGENT_AUDIENCE: undefined as string | undefined,
	APP_ENV: undefined as string | undefined
}));
vi.mock('$app/env/private', () => env);

// A session cookie's value is the signed-in email here; the real signing is tested with session.ts's users.
vi.mock('#lib/server/session.ts', () => ({ SESSION_COOKIE: 'session', readSession: (value: string | undefined) => value ?? null }));

const agentCheck = vi.hoisted(() => ({ result: { ok: false, reason: 'bad token' } as { ok: true; email: string } | { ok: false; reason: string; email?: string } }));
vi.mock('#lib/server/agent-token.ts', () => ({ verifyAgentToken: async () => agentCheck.result }));

const refusals = vi.hoisted(() => [] as { email?: string; reason: string }[]);
vi.mock('#lib/server/security-events.ts', () => ({ refusedSignIn: async (r: { email?: string; reason: string }) => void refusals.push(r) }));

const { handle } = await import('./hooks.server.ts');

const AGENT = 'lesspane-agent@lesspane.iam.gserviceaccount.com';
const basic = (password: string) => 'Basic ' + Buffer.from(`owner:${password}`).toString('base64');

type Outcome = { response?: Response; redirect?: { status: number; location: string }; resolved: boolean; locals: Record<string, unknown> };

async function request(path: string, init: { method?: string; authorization?: string; session?: string } = {}): Promise<Outcome> {
	const url = new URL(path, 'https://lesspane.test');
	const headers = new Headers(init.authorization ? { authorization: init.authorization } : {});
	const locals: Record<string, unknown> = {};
	const outcome: Outcome = { resolved: false, locals };
	const event = {
		url,
		request: new Request(url, { method: init.method ?? 'GET', headers }),
		cookies: { get: (name: string) => (name === 'session' ? init.session : undefined) },
		locals
	};
	const resolve = async () => {
		outcome.resolved = true;
		return new Response('page');
	};
	try {
		outcome.response = await (handle as (input: unknown) => Promise<Response>)({ event, resolve });
	} catch (thrown) {
		const r = thrown as { status?: number; location?: string };
		if (typeof r?.status !== 'number' || typeof r?.location !== 'string') throw thrown;
		outcome.redirect = { status: r.status, location: r.location };
	}
	return outcome;
}

beforeEach(() => {
	Object.assign(env, {
		ADMIN_PASSWORD: undefined,
		GOOGLE_CLIENT_ID: undefined,
		SESSION_SECRET: 'test-secret',
		ADMIN_EMAILS: undefined,
		ADMIN_AGENTS: undefined,
		CREW_EMAILS: undefined,
		ADMIN_AGENT_AUDIENCE: undefined,
		APP_ENV: undefined
	});
	agentCheck.result = { ok: false, reason: 'bad token' };
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('security headers', () => {
	it('are on every public answer', async () => {
		const { response } = await request('/');
		const h = response!.headers;
		expect(h.get('x-content-type-options')).toBe('nosniff');
		expect(h.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
		expect(h.get('x-frame-options')).toBe('DENY');
		expect(h.get('strict-transport-security')).toBe('max-age=31536000');
		expect(h.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()');
		expect(h.get('cross-origin-opener-policy')).toBe('same-origin');
	});

	it('keep staging out of search results, and only staging', async () => {
		expect((await request('/')).response!.headers.get('x-robots-tag')).toBeNull();
		env.APP_ENV = 'staging';
		expect((await request('/')).response!.headers.get('x-robots-tag')).toBe('noindex, nofollow');
	});
});

describe('/admin with a password', () => {
	it('does not exist when no password is set', async () => {
		const { response, resolved } = await request('/admin');
		expect(response!.status).toBe(404);
		expect(resolved).toBe(false);
	});

	it('asks for the password, refuses a wrong one and lets the right one in', async () => {
		env.ADMIN_PASSWORD = 'correct horse';
		const none = await request('/admin');
		expect(none.response!.status).toBe(401);
		expect(none.response!.headers.get('www-authenticate')).toContain('Basic');
		expect(none.resolved).toBe(false);

		const wrong = await request('/admin/tests', { authorization: basic('wrong') });
		expect(wrong.response!.status).toBe(401);
		expect(wrong.resolved).toBe(false);

		const right = await request('/admin', { authorization: basic('correct horse') });
		expect(right.response!.status).toBe(200);
		expect(right.resolved).toBe(true);
		expect(right.locals.adminKind).toBe('owner');
		expect(right.response!.headers.get('x-frame-options')).toBe('DENY');
	});

	it('does not guard pages that only start with the same letters', async () => {
		env.ADMIN_PASSWORD = 'correct horse';
		expect((await request('/administrator')).resolved).toBe(true);
		expect((await request('/crewing')).resolved).toBe(true);
	});
});

describe('/admin as an AI agent', () => {
	beforeEach(() => {
		env.ADMIN_PASSWORD = 'correct horse';
		env.ADMIN_AGENTS = AGENT;
		env.ADMIN_AGENT_AUDIENCE = 'https://lesspane.test';
	});

	it('refuses a bad token and never falls back to another way in', async () => {
		const { response, resolved } = await request('/admin', { authorization: 'Bearer nonsense' });
		expect(response!.status).toBe(401);
		expect(response!.headers.get('www-authenticate')).toContain('invalid_token');
		expect(resolved).toBe(false);
	});

	it('lets a good token read, without caching, and marks it as the agent', async () => {
		agentCheck.result = { ok: true, email: AGENT };
		const { response, resolved, locals } = await request('/admin/api/whoami', { authorization: 'Bearer aaa.bbb.ccc' });
		expect(response!.status).toBe(200);
		expect(resolved).toBe(true);
		expect(locals).toMatchObject({ admin: AGENT, adminKind: 'agent' });
		expect(response!.headers.get('cache-control')).toBe('no-store');
	});

	it('refuses a good token that tries to change something', async () => {
		agentCheck.result = { ok: true, email: AGENT };
		const { response, resolved } = await request('/admin', { method: 'POST', authorization: 'Bearer aaa.bbb.ccc' });
		expect(response!.status).toBe(403);
		expect(response!.headers.get('www-authenticate')).toContain('insufficient_scope');
		expect(resolved).toBe(false);
	});

	it('refuses every agent when the site is set up with another site’s address', async () => {
		agentCheck.result = { ok: true, email: AGENT };
		env.ADMIN_AGENT_AUDIENCE = 'https://staging.example';
		const { response, resolved } = await request('/admin', { authorization: 'Bearer aaa.bbb.ccc' });
		expect(response!.status).toBe(401);
		expect(resolved).toBe(false);
	});
});

describe('Google sign-in', () => {
	beforeEach(() => {
		env.GOOGLE_CLIENT_ID = 'client-id';
		env.ADMIN_EMAILS = 'owner@example.com';
		env.CREW_EMAILS = 'crew@example.com';
	});

	it('sends a visitor without a session to sign in, and remembers the page', async () => {
		const { redirect, resolved } = await request('/admin/tests');
		expect(redirect).toEqual({ status: 303, location: '/auth/login?next=%2Fadmin%2Ftests' });
		expect(resolved).toBe(false);
	});

	it('sends someone who is on no list to sign in again', async () => {
		expect((await request('/admin', { session: 'stranger@example.com' })).redirect?.location).toContain('/auth/login');
		expect((await request('/crew', { session: 'stranger@example.com' })).redirect?.location).toBe('/auth/login?next=/crew');
	});

	it('lets the owner into /admin and /crew', async () => {
		const admin = await request('/admin', { session: 'owner@example.com' });
		expect(admin.resolved).toBe(true);
		expect(admin.locals).toMatchObject({ admin: 'owner@example.com', adminKind: 'owner' });
		expect((await request('/crew', { session: 'owner@example.com' })).resolved).toBe(true);
	});

	it('keeps the crew on their one page', async () => {
		const admin = await request('/admin', { session: 'crew@example.com' });
		expect(admin.redirect).toEqual({ status: 303, location: '/crew' });
		expect(admin.resolved).toBe(false);
		const crew = await request('/crew', { session: 'crew@example.com' });
		expect(crew.resolved).toBe(true);
		expect(crew.locals).toMatchObject({ admin: 'crew@example.com', adminKind: 'crew' });
	});
});

describe('/crew with a password', () => {
	it('does not exist without one, and needs the right one', async () => {
		expect((await request('/crew')).response!.status).toBe(404);
		env.ADMIN_PASSWORD = 'correct horse';
		expect((await request('/crew')).response!.status).toBe(401);
		const right = await request('/crew', { authorization: basic('correct horse') });
		expect(right.resolved).toBe(true);
		expect(right.locals.adminKind).toBe('owner');
	});
});

it('a refused agent is recorded with its account, and is never told that account', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const email = 'probe@somebody-else.iam.gserviceaccount.com';
	agentCheck.result = { ok: false, reason: 'service account is not an agent here', email };
	refusals.length = 0;
	const { response, resolved } = await request('/admin', { authorization: 'Bearer a.b.c' });
	expect(resolved).toBe(false);
	expect(response?.status).toBe(401);
	expect((await response!.text()) + JSON.stringify([...response!.headers])).not.toContain('probe@');
	expect(refusals).toMatchObject([{ email, reason: 'service account is not an agent here' }]);
	expect(String(warn.mock.calls[0][0])).toContain(email);
	warn.mockRestore();
});
