import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Google sign-in for the owner and the crew, start to finish with Google itself replaced: the request sent to
// Google, what the callback accepts and refuses, and what the gate on /admin and /crew does with the session.
// The real Google leg (a consent screen, a real ID token) can only be checked on a deployed copy.

const env: Record<string, string | undefined> = {};
vi.mock('$app/env/private', () => env);

/** What "Google" answers at the callback; each test sets it. */
const google = { claims: {} as Record<string, unknown> | undefined, idToken: 'id-token' as string | undefined, asked: {} as Record<string, unknown> };
vi.mock('#lib/server/security-events.ts', () => ({ refusedSignIn: async () => {} })); // tested on its own
vi.mock('google-auth-library', () => ({
	OAuth2Client: class {
		constructor(
			readonly id: string,
			readonly secret: string,
			readonly redirectUri: string
		) {
			google.asked = { id, secret, redirectUri };
		}
		async getToken(opts: { code: string; codeVerifier: string }) {
			google.asked = { ...google.asked, ...opts };
			return { tokens: { id_token: google.idToken } };
		}
		async verifyIdToken(opts: { audience: string }) {
			google.asked = { ...google.asked, audience: opts.audience };
			return { getPayload: () => google.claims };
		}
	}
}));

const login = await import('../../routes/auth/login/+server.ts');
const callback = await import('../../routes/auth/callback/+server.ts');
const logout = await import('../../routes/auth/logout/+server.ts');
const { handle } = await import('../../hooks.server.ts');
const { SESSION_COOKIE, makeSession, readSession } = await import('./session.ts');

type Jar = Map<string, { value: string; opts: Record<string, unknown> }>;
const cookiesOf = (jar: Jar) => ({
	get: (n: string) => jar.get(n)?.value,
	set: (n: string, value: string, opts: Record<string, unknown>) => void jar.set(n, { value, opts }),
	delete: (n: string) => void jar.delete(n)
});
/** Runs a handler and returns what it threw (SvelteKit redirects and errors are thrown) or returned. */
async function run(fn: () => unknown): Promise<{ status: number; location?: string; message?: string; response?: Response }> {
	try {
		const response = (await fn()) as Response;
		return { status: response.status, response };
	} catch (e) {
		const t = e as { status: number; location?: string; body?: { message: string } };
		if (typeof t?.status !== 'number') throw e;
		return { status: t.status, location: t.location, message: t.body?.message };
	}
}
const start = (next: string, jar: Jar = new Map()) =>
	run(() => login.GET({ url: new URL(`https://lesspane.test/auth/login?next=${encodeURIComponent(next)}`), cookies: cookiesOf(jar) } as never)).then((r) => ({ ...r, jar }));
const finish = (jar: Jar, query: string) => run(() => callback.GET({ url: new URL(`https://lesspane.test/auth/callback?${query}`), cookies: cookiesOf(jar) } as never));
const saved = (jar: Jar) => JSON.parse(jar.get('lp_oauth')!.value) as { state: string; nonce: string; verifier: string; next: string };

/** Signs in as far as the callback, with Google vouching for `email`. */
async function signIn(email: string, next = '/admin', claims: Record<string, unknown> = {}) {
	const { jar } = await start(next);
	const s = saved(jar);
	google.idToken = 'id-token';
	google.claims = { email, email_verified: true, nonce: s.nonce, ...claims };
	return { jar, s, result: await finish(jar, `code=abc&state=${s.state}`) };
}

beforeEach(() => {
	for (const k of Object.keys(env)) delete env[k];
	Object.assign(env, {
		GOOGLE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
		GOOGLE_CLIENT_SECRET: 'client-secret',
		SESSION_SECRET: 'session-secret',
		ADMIN_EMAILS: 'owner@lesspane.com, second@lesspane.com',
		CREW_EMAILS: 'crew@example.com',
		ADMIN_AGENTS: undefined,
		ADMIN_AGENT_AUDIENCE: undefined,
		ADMIN_PASSWORD: undefined,
		APP_ENV: undefined
	});
});

describe('starting sign-in', () => {
	it('sends the owner to Google with PKCE, a state and a nonce, and keeps their secrets in a short HttpOnly cookie', async () => {
		const { status, location, jar } = await start('/admin');
		expect(status).toBe(303);
		const to = new URL(location!);
		expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
		const q = to.searchParams;
		const s = saved(jar);
		expect(q.get('client_id')).toBe(env.GOOGLE_CLIENT_ID);
		expect(q.get('redirect_uri')).toBe('https://lesspane.test/auth/callback');
		expect(q.get('response_type')).toBe('code');
		expect(q.get('scope')).toBe('openid email');
		expect(q.get('state')).toBe(s.state);
		expect(q.get('nonce')).toBe(s.nonce);
		expect(q.get('code_challenge_method')).toBe('S256');
		expect(q.get('code_challenge')).toBe(createHash('sha256').update(s.verifier).digest('base64url'));
		expect(q.get('hd')).toBe('lesspane.com');
		expect(jar.get('lp_oauth')!.opts).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/auth', maxAge: 600 });
		// The verifier never travels to Google in the clear.
		expect(location).not.toContain(s.verifier);
	});

	it('gives the crew no domain hint, since they use their own Google accounts', async () => {
		const { location, jar } = await start('/crew');
		expect(new URL(location!).searchParams.get('hd')).toBeNull();
		expect(saved(jar).next).toBe('/crew');
	});

	it('only ever comes back to /admin or /crew, whatever `next` says', async () => {
		for (const [asked, want] of [
			['/admin/tests', '/admin/tests'],
			['https://evil.example/', '/admin'],
			['//evil.example', '/admin'],
			['/crew/../admin', '/admin'],
			['', '/admin']
		]) {
			expect(saved((await start(asked)).jar).next, asked).toBe(want);
		}
	});

	it('does not exist when Google sign-in is not set up', async () => {
		env.GOOGLE_CLIENT_ID = undefined;
		expect((await start('/admin')).status).toBe(404);
		expect((await finish(new Map(), 'code=abc&state=x')).status).toBe(404);
	});
});

describe('coming back from Google', () => {
	it('signs a listed owner in: a 12-hour HttpOnly session, and on to the page they asked for', async () => {
		const { jar, s, result } = await signIn('Owner@LessPane.com', '/admin/tests');
		expect(result).toMatchObject({ status: 303, location: '/admin/tests' });
		const session = jar.get(SESSION_COOKIE)!;
		expect(session.opts).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 12 * 3600 });
		expect(readSession(session.value, env.SESSION_SECRET!)).toBe('Owner@LessPane.com');
		// The code was traded with this sign-in's own verifier, and the token checked against this site's client id.
		expect(google.asked).toMatchObject({ code: 'abc', codeVerifier: s.verifier, audience: env.GOOGLE_CLIENT_ID, redirectUri: 'https://lesspane.test/auth/callback' });
		// The one-time cookie is gone.
		expect(jar.has('lp_oauth')).toBe(false);
	});

	it('sends a crew member to /crew, even if they asked for /admin', async () => {
		const { result } = await signIn('crew@example.com', '/admin');
		expect(result).toMatchObject({ status: 303, location: '/crew' });
	});

	it('refuses anyone not on a list, by name, and gives no session', async () => {
		const { jar, result } = await signIn('stranger@gmail.com');
		expect(result.status).toBe(403);
		expect(result.message).toContain('stranger@gmail.com');
		expect(jar.has(SESSION_COOKIE)).toBe(false);
	});

	it('refuses an address Google has not verified, and a token made for another sign-in', async () => {
		expect((await signIn('owner@lesspane.com', '/admin', { email_verified: false })).result.status).toBe(403);
		const replayed = await signIn('owner@lesspane.com', '/admin', { nonce: 'someone-elses-nonce' });
		expect(replayed.result.status).toBe(403);
		expect(replayed.jar.has(SESSION_COOKIE)).toBe(false);
	});

	it('refuses a wrong state, a missing code, and a callback with no sign-in in progress', async () => {
		const { jar } = await start('/admin');
		expect((await finish(jar, 'code=abc&state=forged')).status).toBe(400);
		// The first try used up the cookie, so the right state no longer works either.
		expect(jar.has('lp_oauth')).toBe(false);
		const again = await start('/admin');
		expect((await finish(again.jar, `state=${saved(again.jar).state}`)).status).toBe(400);
		expect((await finish(new Map(), 'code=abc&state=x')).status).toBe(400);
	});

	it('refuses when Google returns no identity', async () => {
		const { jar } = await start('/admin');
		google.idToken = undefined;
		expect((await finish(jar, `code=abc&state=${saved(jar).state}`)).status).toBe(400);
	});

	it('signing out clears the session', async () => {
		const jar: Jar = new Map([[SESSION_COOKIE, { value: 'x', opts: {} }]]);
		expect(await run(() => logout.POST({ cookies: cookiesOf(jar) } as never))).toMatchObject({ status: 303, location: '/' });
		expect(jar.has(SESSION_COOKIE)).toBe(false);
	});
});

describe('the gate on /admin and /crew', () => {
	const visit = (path: string, session?: string, method = 'GET') => {
		const jar: Jar = new Map(session ? [[SESSION_COOKIE, { value: session, opts: {} }]] : []);
		const locals: Record<string, unknown> = {};
		const event = { url: new URL(`https://lesspane.test${path}`), request: new Request(`https://lesspane.test${path}`, { method }), cookies: cookiesOf(jar), locals };
		return run(() => handle({ event, resolve: async () => new Response('the page') } as never)).then((r) => ({ ...r, locals }));
	};
	const sessionFor = (email: string, now = Date.now()) => makeSession(email, env.SESSION_SECRET!, now);

	it('sends a visitor with no session to sign in, remembering where they were going', async () => {
		expect(await visit('/admin/tests')).toMatchObject({ status: 303, location: '/auth/login?next=%2Fadmin%2Ftests' });
		expect(await visit('/crew')).toMatchObject({ status: 303, location: '/auth/login?next=/crew' });
	});

	it('lets an owner into both, and says who it is', async () => {
		const admin = await visit('/admin', sessionFor('owner@lesspane.com'));
		expect(admin.status).toBe(200);
		expect(admin.locals).toMatchObject({ admin: 'owner@lesspane.com', adminKind: 'owner' });
		expect((await visit('/crew', sessionFor('second@lesspane.com'))).locals).toMatchObject({ adminKind: 'owner' });
	});

	it('lets the crew into /crew only', async () => {
		const crew = await visit('/crew', sessionFor('crew@example.com'));
		expect(crew.status).toBe(200);
		expect(crew.locals).toMatchObject({ admin: 'crew@example.com', adminKind: 'crew' });
		expect(await visit('/admin', sessionFor('crew@example.com'))).toMatchObject({ status: 303, location: '/crew' });
		expect(await visit('/admin/api/requests', sessionFor('crew@example.com'))).toMatchObject({ status: 303, location: '/crew' });
	});

	it('stops working the moment an address is taken off its list, though the session is still valid', async () => {
		const owner = sessionFor('second@lesspane.com');
		const crew = sessionFor('crew@example.com');
		env.ADMIN_EMAILS = 'owner@lesspane.com';
		env.CREW_EMAILS = '';
		expect((await visit('/admin', owner)).status).toBe(303);
		expect((await visit('/crew', crew)).status).toBe(303);
	});

	it('refuses an expired session, a forged one, and one signed with an old secret', async () => {
		expect((await visit('/admin', sessionFor('owner@lesspane.com', Date.now() - 13 * 3600_000))).status).toBe(303);
		const [e, x] = sessionFor('crew@example.com').split('.');
		expect((await visit('/admin', `${Buffer.from('owner@lesspane.com').toString('base64url')}.${x}.${e}`)).status).toBe(303);
		const old = sessionFor('owner@lesspane.com');
		env.SESSION_SECRET = 'rotated';
		expect((await visit('/admin', old)).status).toBe(303);
	});

	it('with Google sign-in on, the password is no way in', async () => {
		env.ADMIN_PASSWORD = 'hunter2';
		const jar: Jar = new Map();
		const request = new Request('https://lesspane.test/admin', { headers: { authorization: `Basic ${Buffer.from('owner:hunter2').toString('base64')}` } });
		const r = await run(() => handle({ event: { url: new URL(request.url), request, cookies: cookiesOf(jar), locals: {} }, resolve: async () => new Response('the page') } as never));
		expect(r.status).toBe(303);
	});

	it('without Google sign-in, falls back to the password, and to nothing at all when there is none', async () => {
		env.GOOGLE_CLIENT_ID = undefined;
		expect((await visit('/admin')).status).toBe(404);
		expect((await visit('/crew')).status).toBe(404);
		env.ADMIN_PASSWORD = 'hunter2';
		const refused = await visit('/admin');
		expect(refused.status).toBe(401);
		expect(refused.response!.headers.get('www-authenticate')).toContain('Basic');
		// A Google session is worth nothing on a copy that uses the password.
		expect((await visit('/admin', sessionFor('owner@lesspane.com'))).status).toBe(401);
	});

	it('leaves public pages alone and adds the security headers', async () => {
		const home = await visit('/');
		expect(home.status).toBe(200);
		expect(home.response!.headers.get('x-frame-options')).toBe('DENY');
		expect(home.response!.headers.get('x-content-type-options')).toBe('nosniff');
		expect(home.response!.headers.get('x-robots-tag')).toBeNull();
		env.APP_ENV = 'staging';
		expect((await visit('/')).response!.headers.get('x-robots-tag')).toBe('noindex, nofollow');
	});
});
