import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyAgentToken } from './agent-token';

// Real signatures with a throwaway key standing in for Google's: the same library path as production, minus the
// fetch of Google's public keys.

const AGENT = 'lesspane-agent@lesspane.iam.gserviceaccount.com';
const SITE = 'https://staging.example';

const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: typeof key) => k.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const certs = { k1: pem(key) };

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

function token(claims: Record<string, unknown> = {}, options: { header?: object; signWith?: typeof key } = {}) {
	const head = b64(options.header ?? { alg: 'RS256', kid: 'k1', typ: 'JWT' });
	const body = b64({
		iss: 'https://accounts.google.com',
		aud: SITE,
		azp: '1234567890',
		sub: '1234567890',
		email: AGENT,
		email_verified: true,
		iat: now() - 10,
		exp: now() + 3590,
		...claims
	});
	const signature = createSign('RSA-SHA256')
		.update(`${head}.${body}`)
		.sign((options.signWith ?? key).privateKey, 'base64url');
	return `${head}.${body}.${signature}`;
}

const check = (t: string, overrides: Partial<{ audience: string; agents: string }> = {}) =>
	verifyAgentToken(t, { audience: SITE, agents: AGENT, certs, ...overrides });

describe('verifyAgentToken', () => {
	it('accepts a Google-signed token for this site from a listed service account', async () => {
		expect(await check(token())).toEqual({ ok: true, email: AGENT, subject: '1234567890' });
		expect(await check(token({ iss: 'accounts.google.com' }))).toMatchObject({ ok: true });
	});

	it.each([
		['agent access is off', token(), { agents: '' }, 'agent access is not set up on this site'],
		['no audience configured', token(), { audience: '' }, 'agent access is not set up on this site'],
		['a token for another site', token({ aud: 'https://lesspane.com' }), {}, 'token is for another site'],
		['another issuer', token({ iss: 'https://evil.example' }), {}, 'not issued by Google'],
		['an expired token', token({ iat: now() - 7200, exp: now() - 3600 }), {}, 'token expired'],
		['a token that lives too long', token({ exp: now() + 7200 }), {}, 'token lives too long'],
		['a token from the future', token({ iat: now() + 900, exp: now() + 1800 }), {}, 'token not valid yet'],
		['an unverified email', token({ email_verified: false }), {}, 'token has no verified email (use --include-email)'],
		['no email at all', token({ email: undefined }), {}, 'token has no verified email (use --include-email)'],
		['a person’s account', token({ email: 'someone@example.com' }), { agents: 'someone@example.com' }, 'only service accounts can be agents'],
		['an unlisted service account', token({ email: 'other-bot@lesspane.iam.gserviceaccount.com' }), {}, 'service account is not an agent here'],
		['the wrong key', token({}, { signWith: otherKey }), {}, 'bad signature'],
		['an unknown key ID', token({}, { header: { alg: 'RS256', kid: 'nope' } }), {}, 'unknown signing key'],
		['alg none', token({}, { header: { alg: 'none', kid: 'k1' } }), {}, 'not a Google-signed token'],
		['HMAC', token({}, { header: { alg: 'HS256', kid: 'k1' } }), {}, 'not a Google-signed token']
	])('refuses %s', async (_name, t, overrides, reason) => {
		expect(await check(t, overrides)).toMatchObject({ ok: false, reason });
	});

	it('refuses a token whose claims were changed after signing', async () => {
		const [head, , signature] = token().split('.');
		const forged = `${head}.${b64({ iss: 'https://accounts.google.com', aud: SITE, email: AGENT, email_verified: true, iat: now(), exp: now() + 600 })}.${signature}`;
		expect(await check(forged)).toEqual({ ok: false, reason: 'bad signature' });
	});

	it('names the account only when the token itself was good', async () => {
		const email = 'probe@somebody-else.iam.gserviceaccount.com';
		expect(await check(token({ email }))).toMatchObject({ ok: false, email });
		expect(await check(token({ email }, { signWith: otherKey }))).not.toHaveProperty('email');
		expect(await check(token({ email, email_verified: false }))).not.toHaveProperty('email');
	});

	it('never puts the token in its reason', async () => {
		const t = token({}, { signWith: otherKey });
		const result = await check(t);
		expect(result.ok).toBe(false);
		expect(JSON.stringify(result)).not.toContain(t.split('.')[1]);
	});
});
