import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ SESSION_SECRET: 'test-secret-for-oauth', STORAGE: 'file' }));

const oauth = await import('./oauth.ts');
const { sign, verify } = await import('./agent-secrets.ts');
const http = await import('./oauth-http.ts');
const { MemoryStore, setOpsStore } = await import('./ops/store.ts');

// OAuth for the MCP server: each check that keeps one person's approval from being used by another app, for
// another address, on another site, or twice.

const origin = 'https://lesspane.example';
const redirect = 'https://assistant.example/callback';
const verifier = 'v'.repeat(50);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const now = Date.parse('2026-12-24T12:00:00Z');

const register = (extra: object = {}) => oauth.registerClient({ client_name: 'Test Assistant', redirect_uris: [redirect], ...extra }, now);
const ask = (clientId: string, extra: Record<string, string> = {}) =>
	new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', ...extra });

/** A fresh "used once" book, like the shared store. */
const spender = () => {
	const used = new Set<string>();
	return async (kind: string, id: string) => (used.has(kind + id) ? false : (used.add(kind + id), true));
};

/** The whole flow up to the code the app receives. */
function codeFor(email = 'pat@example.com', clientId = register().client_id) {
	const req = oauth.readAuthRequest(ask(clientId), origin);
	const pending = oauth.readApproval(oauth.approvalToken(req, email, 'browser-1', now), now)!;
	const back = new URL(oauth.approve(pending, now));
	return { clientId, code: back.searchParams.get('code')!, back };
}
const trade = (code: string, clientId: string, extra: Record<string, string> = {}) =>
	new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: redirect, code_verifier: verifier, ...extra });

describe('discovery', () => {
	it('names the MCP endpoint as the resource and this site as its authorization server', () => {
		expect(oauth.protectedResourceMetadata(origin)).toMatchObject({ resource: `${origin}/mcp`, authorization_servers: [origin] });
		const as = oauth.authorizationServerMetadata(origin);
		expect(as).toMatchObject({ issuer: origin, code_challenge_methods_supported: ['S256'], grant_types_supported: ['authorization_code'], token_endpoint_auth_methods_supported: ['none'] });
		for (const k of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint'] as const) expect(as[k].startsWith(`${origin}/oauth/`)).toBe(true);
	});

	it('challenges with the metadata address, and cannot be broken out of by a description', () => {
		expect(oauth.bearerChallenge(origin)).toBe(`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="bookings"`);
		expect(oauth.bearerChallenge(origin, 'invalid_token', 'bad "quote"\r\nX: y')).not.toMatch(/[\r\n]|"quote"/);
	});
});

describe('registering an app', () => {
	it('gives a client id that reads back as the same name and redirect addresses', () => {
		const c = register();
		expect(c.token_endpoint_auth_method).toBe('none');
		expect(oauth.readClient(c.client_id)).toEqual({ name: 'Test Assistant', redirectUris: [redirect] });
	});

	it('accepts a loopback address for a desktop app, and nothing else over plain http', () => {
		expect(oauth.allowedRedirect('http://127.0.0.1:53124/cb')).toBe(true);
		expect(oauth.allowedRedirect('http://localhost:8976/cb')).toBe(true);
		for (const bad of ['http://assistant.example/cb', 'javascript:alert(1)', 'myapp://cb', 'https://a.example/cb#frag', 'https://user:pw@a.example/cb', 'not a url', `https://a.example/${'x'.repeat(400)}`]) {
			expect(oauth.allowedRedirect(bad), bad).toBe(false);
		}
	});

	it('refuses no redirect address, a bad one, too many, and a client that wants a secret', () => {
		expect(() => oauth.registerClient({}, now)).toThrow(oauth.OAuthError);
		expect(() => register({ redirect_uris: [redirect, 'http://evil.example/cb'] })).toThrow(/https/);
		expect(() => register({ redirect_uris: Array(6).fill(redirect) })).toThrow(oauth.OAuthError);
		expect(() => register({ token_endpoint_auth_method: 'client_secret_basic' })).toThrow(/public clients/);
	});

	it('strips markup and control characters from the name it will show a person', () => {
		expect(register({ client_name: '<b>Bank</b>\nof You' }).client_name).toBe('b Bank b of You');
		// It is emailed to whatever address was typed, so it can carry no link, address or domain of its own.
		expect(register({ client_name: 'Claim your prize at https://win.example/now' }).client_name).toBe('Claim your prize at https win example now');
		expect(register({ client_name: 'mail prizes@win.example' }).client_name).toBe('mail prizes win example');
		expect(register({ client_name: 'Acme Inc. (beta)' }).client_name).toBe('Acme Inc. (beta)');
		expect(register({ client_name: 'Café Assistant' }).client_name).toBe('Café Assistant');
		expect(register({ client_name: '' }).client_name).toBe('An unnamed app');
	});

	it('does not accept a client id it did not sign', () => {
		const c = register().client_id;
		expect(oauth.readClient(c.slice(0, -2) + 'xx')).toBeNull();
		expect(oauth.readClient(sign('quote', { n: 'x', r: [redirect] }))).toBeNull();
	});
});

describe('the authorization request', () => {
	const id = register().client_id;

	it('reads a good one', () => {
		expect(oauth.readAuthRequest(ask(id), origin)).toMatchObject({ clientName: 'Test Assistant', redirectUri: redirect, redirectHost: 'assistant.example', state: 'xyz', resource: `${origin}/mcp` });
	});

	it('refuses an unknown app and an address the app did not register, before anything else', () => {
		expect(() => oauth.readAuthRequest(ask('nope'), origin)).toThrow(/not registered/);
		expect(() => oauth.readAuthRequest(ask(id, { redirect_uri: 'https://evil.example/cb' }), origin)).toThrow(/did not register/);
	});

	it('requires PKCE with S256, the code response type, the one scope and this resource', () => {
		expect(() => oauth.readAuthRequest(ask(id, { code_challenge_method: 'plain' }), origin)).toThrow(/PKCE/);
		expect(() => oauth.readAuthRequest(ask(id, { code_challenge: 'short' }), origin)).toThrow(/PKCE/);
		expect(() => oauth.readAuthRequest(ask(id, { response_type: 'token' }), origin)).toThrow(/response_type/);
		expect(() => oauth.readAuthRequest(ask(id, { scope: 'bookings admin' }), origin)).toThrow(/scope/);
		expect(() => oauth.readAuthRequest(ask(id, { resource: 'https://other.example/mcp' }), origin)).toThrow(/resource/);
		expect(oauth.readAuthRequest(ask(id, { resource: `${origin}/mcp`, scope: 'bookings' }), origin).resource).toBe(`${origin}/mcp`);
	});

	it('calls a loopback address what it is', () => {
		const local = oauth.registerClient({ redirect_uris: ['http://127.0.0.1:5000/cb'] }, now).client_id;
		expect(oauth.readAuthRequest(ask(local, { redirect_uri: 'http://127.0.0.1:5000/cb' }), origin).redirectHost).toBe('an app on this computer');
	});
});

describe('the emailed approval', () => {
	const req = oauth.readAuthRequest(ask(register().client_id), origin);

	it('reads back who asked and for which address, until it lapses', () => {
		const t = oauth.approvalToken(req, 'pat@example.com', 'browser-1', now);
		expect(oauth.readApproval(t, now)).toMatchObject({ email: 'pat@example.com', clientName: 'Test Assistant', redirectHost: 'assistant.example' });
		expect(oauth.readApproval(t, now + oauth.APPROVAL_MINUTES * 60_000 + 1)).toBeNull();
		// Change a character in the middle of the signature. Not the last one: its low bits are padding in base64url,
		// so some swaps there decode to the same bytes and the link still verifies (this failed one run in a few).
		const i = t.length - 10;
		expect(oauth.readApproval(t.slice(0, i) + (t[i] === 'A' ? 'B' : 'A') + t.slice(i + 1), now)).toBeNull();
	});

	it('only counts in the browser that asked', () => {
		const pending = oauth.readApproval(oauth.approvalToken(req, 'pat@example.com', 'browser-1', now), now)!;
		expect(oauth.sameBrowser(pending, 'browser-1')).toBe(true);
		expect(oauth.sameBrowser(pending, 'browser-2')).toBe(false);
		expect(oauth.sameBrowser(pending, undefined)).toBe(false);
	});

	it('sends the person back to the registered address with a code and the app’s state; No sends an error and no code', () => {
		const pending = oauth.readApproval(oauth.approvalToken(req, 'pat@example.com', 'browser-1', now), now)!;
		const yes = new URL(oauth.approve(pending, now));
		expect(yes.origin + yes.pathname).toBe(redirect);
		expect(yes.searchParams.get('state')).toBe('xyz');
		expect(yes.searchParams.get('code')).toBeTruthy();
		const no = new URL(oauth.deny(pending));
		expect(no.searchParams.get('error')).toBe('access_denied');
		expect(no.searchParams.get('code')).toBeNull();
	});
});

describe('trading the code for a token', () => {
	it('gives a one-hour token that reads back as the approved address, for this site only', async () => {
		const { code, clientId } = codeFor();
		const out = await oauth.exchangeCode(trade(code, clientId), origin, spender(), now);
		expect(out).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'bookings' });
		expect(oauth.readAccessToken(out.access_token, origin, now)).toEqual({ email: 'pat@example.com', client: 'Test Assistant' });
		expect(oauth.readAccessToken(out.access_token, 'https://other.example', now)).toBeNull();
		expect(oauth.readAccessToken(out.access_token, origin, now + 3601_000)).toBeNull();
	});

	it('works once', async () => {
		const { code, clientId } = codeFor();
		const spend = spender();
		await oauth.exchangeCode(trade(code, clientId), origin, spend, now);
		await expect(oauth.exchangeCode(trade(code, clientId), origin, spend, now)).rejects.toMatchObject({ code: 'invalid_grant' });
	});

	it('refuses a wrong verifier, another app, another redirect address, a late code, and leaves the code unspent', async () => {
		const { code, clientId } = codeFor();
		const spend = vi.fn(spender());
		const other = oauth.registerClient({ client_name: 'Other', redirect_uris: [redirect] }, now).client_id;
		for (const form of [
			trade(code, clientId, { code_verifier: 'w'.repeat(50) }),
			trade(code, clientId, { code_verifier: '' }),
			trade(code, other),
			trade(code, clientId, { redirect_uri: 'https://evil.example/cb' }),
			trade(code + 'x', clientId)
		]) {
			await expect(oauth.exchangeCode(form, origin, spend, now)).rejects.toMatchObject({ code: 'invalid_grant' });
		}
		await expect(oauth.exchangeCode(trade(code, clientId), origin, spend, now + oauth.CODE_SECONDS * 1000 + 1)).rejects.toMatchObject({ code: 'invalid_grant' });
		expect(spend).not.toHaveBeenCalled();
		// The rightful app can still trade it.
		await expect(oauth.exchangeCode(trade(code, clientId), origin, spend, now)).resolves.toHaveProperty('access_token');
	});

	it('refuses other grant types (there are no refresh tokens) and another resource', async () => {
		const { code, clientId } = codeFor();
		await expect(oauth.exchangeCode(trade(code, clientId, { grant_type: 'refresh_token' }), origin, spender(), now)).rejects.toMatchObject({ code: 'unsupported_grant_type' });
		await expect(oauth.exchangeCode(trade(code, clientId, { resource: 'https://other.example/mcp' }), origin, spender(), now)).rejects.toMatchObject({ code: 'invalid_target' });
	});

	it('does not take one kind of signed value for another', () => {
		const { code, clientId } = codeFor();
		// A code, an approval link or a client id is not an access token.
		expect(oauth.readAccessToken(code, origin, now)).toBeNull();
		expect(oauth.readAccessToken(clientId, origin, now)).toBeNull();
		expect(oauth.readAccessToken(sign('oauth-code', { sub: 'pat@example.com', cn: 'x', aud: `${origin}/mcp`, scope: 'bookings', exp: now / 1000 + 100 }), origin, now)).toBeNull();
	});
});

describe('signed values', () => {
	it('have one spelling: no other string passes as the same value', () => {
		const t = sign('oauth-access', { sub: 'pat@example.com' });
		expect(verify('oauth-access', t)).toEqual({ sub: 'pat@example.com' });
		const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
		// Every other last character, including those that differ only in the padding bits base64url ignores.
		for (const ch of alphabet) if (ch !== t.at(-1)) expect(verify('oauth-access', t.slice(0, -1) + ch), ch).toBeNull();
		// Characters a lenient decoder skips.
		for (const extra of ['=', ' ', '\n', '!', '==']) {
			expect(verify('oauth-access', t + extra), JSON.stringify(extra)).toBeNull();
			expect(verify('oauth-access', t.replace('.', `${extra}.`)), JSON.stringify(extra)).toBeNull();
		}
		expect(verify('oauth-code', t)).toBeNull();
	});
});

describe('sign-in emails', () => {
	it('stop at three an hour for one address, and at a ceiling for the whole site', async () => {
		setOpsStore(new MemoryStore());
		const at = Date.parse('2026-12-25T10:00:00Z');
		const one = [];
		for (let i = 0; i < 4; i++) one.push(await http.allowSignInEmail('pat@example.com', at));
		expect(one).toEqual([true, true, true, false]);
		// A long list of other addresses, one email each: the site stops, whoever is asking.
		let sent = 3;
		for (let i = 0; i < 60; i++) if (await http.allowSignInEmail(`person${i}@example.com`, at)) sent++;
		expect(sent).toBe(http.SIGN_IN_EMAILS_PER_HOUR_SITE);
		// The next hour starts again.
		expect(await http.allowSignInEmail('someone@example.com', at + 3_600_000)).toBe(true);
		setOpsStore(null);
	});
});
