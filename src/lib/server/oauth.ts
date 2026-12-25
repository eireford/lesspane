import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { business } from '#lib/config.ts';
import { sign, verify } from './agent-secrets.ts';

// OAuth 2.1 for the MCP server, so an outside AI agent can prove WHO IT ACTS FOR (docs/agent-identity.md).
//
// LessPane has no customer accounts, and this adds none. A customer's identity here is what it is everywhere else
// on the site: control of an email address. The flow is the standard authorization-code flow with PKCE that MCP
// clients already speak (MCP authorization, 2025-06-18), with LessPane as both the resource server (/mcp) and a
// very small authorization server:
//
//   1. The agent's app discovers the server      /.well-known/oauth-protected-resource, /.well-known/oauth-authorization-server
//   2. registers itself                          POST /oauth/register  (public client, no secret)
//   3. sends its person to                       GET  /oauth/authorize (they type their email)
//   4. LessPane emails that address a link       /oauth/approve?t=…    (they read who is asking, and press Allow)
//   5. the app trades the code for a token       POST /oauth/token     (with the PKCE verifier)
//   6. and calls /mcp with                       Authorization: Bearer <token>
//
// Nothing here is stored except one "this code was used" marker: client ids, approval links, codes and tokens are
// all values this server signed (HMAC with SESSION_SECRET, one purpose each, agent-secrets.ts) and can check again.
// The cost of that simplicity is that a token cannot be revoked before it expires, so tokens are short (an hour)
// and there are no refresh tokens: after an hour the person approves again.
//
// What a token is good for is decided in orders.ts and the MCP route, not here. This module only answers "which
// email address did the person holding this token prove they control, and which app did they approve?".

export const SCOPE = 'bookings';
export const ACCESS_SECONDS = 3600;
/** The emailed approval link: long enough to find the email, short enough to be about now. */
export const APPROVAL_MINUTES = 15;
/** The authorization code: the app trades it at once. */
export const CODE_SECONDS = 60;

const MAX_SIGNED = 6000;
const b64url = (b: Buffer) => b.toString('base64url');
const sha256 = (s: string) => createHash('sha256').update(s).digest();
/** A short fingerprint of a client id, so the values that travel on don't have to carry all of it. */
const fingerprint = (clientId: string) => b64url(sha256(clientId)).slice(0, 22);

export class OAuthError extends Error {
	constructor(
		/** The RFC 6749 error code. */
		readonly code: 'invalid_request' | 'invalid_client' | 'invalid_grant' | 'unsupported_grant_type' | 'unsupported_response_type' | 'invalid_scope' | 'invalid_target' | 'invalid_client_metadata' | 'invalid_redirect_uri',
		message: string,
		readonly status = 400
	) {
		super(message);
	}
}

// ---------- Discovery ----------

/** The MCP endpoint's address: the `resource` a token is made for, and the `aud` it carries. */
export const resourceOf = (origin: string) => `${origin}/mcp`;

/** RFC 9728: where the MCP server says who issues its tokens. */
export const protectedResourceMetadata = (origin: string) => ({
	resource: resourceOf(origin),
	authorization_servers: [origin],
	scopes_supported: [SCOPE],
	bearer_methods_supported: ['header'],
	resource_name: `${business.name} bookings`,
	resource_documentation: `${origin}/agents`
});

/** RFC 8414: the authorization server's endpoints and what it supports. */
export const authorizationServerMetadata = (origin: string) => ({
	issuer: origin,
	authorization_endpoint: `${origin}/oauth/authorize`,
	token_endpoint: `${origin}/oauth/token`,
	registration_endpoint: `${origin}/oauth/register`,
	response_types_supported: ['code'],
	grant_types_supported: ['authorization_code'],
	code_challenge_methods_supported: ['S256'],
	token_endpoint_auth_methods_supported: ['none'],
	scopes_supported: [SCOPE],
	service_documentation: `${origin}/agents`
});

/** The challenge an MCP client follows to start signing in (RFC 9728 section 5.1, RFC 6750). */
export function bearerChallenge(origin: string, error?: 'invalid_token', description?: string): string {
	const parts = [`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`, `scope="${SCOPE}"`];
	if (error) parts.push(`error="${error}"`);
	if (description) parts.push(`error_description="${description.replace(/[^\x20-\x7e]|["\\]/g, '')}"`);
	return parts.join(', ');
}

// ---------- Clients (RFC 7591 dynamic registration, stateless) ----------

export type Client = { name: string; redirectUris: string[] };

const MAX_REDIRECTS = 5;
const MAX_URI = 300;
const MAX_NAME = 80;

/**
 * A redirect address an app may use: https anywhere, or plain http to this computer only (a desktop or command-line
 * app listening on a loopback port, RFC 8252). No fragments. Anything else is refused at registration, so the
 * authorize page never has to wonder where a code might go.
 */
export function allowedRedirect(uri: string): boolean {
	if (typeof uri !== 'string' || uri.length > MAX_URI) return false;
	let u: URL;
	try {
		u = new URL(uri);
	} catch {
		return false;
	}
	if (u.hash || u.username || u.password) return false;
	if (u.protocol === 'https:') return true;
	return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

/**
 * An app's name as it may be shown and emailed. No slashes, colons or at-signs, so no links or addresses; a dot only
 * between a letter or digit and a space or the end ("Acme Inc."), so "win.example" cannot be read as a web address.
 */
export const cleanName = (raw: string) =>
	raw
		.normalize('NFKC')
		.replace(/[^\p{L}\p{N} .,'&()+-]/gu, ' ')
		.replace(/\.(?=\S)/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, MAX_NAME)
		.trim();

/** Registers a public client. The client id IS the registration, signed: there is no table of clients. */
export function registerClient(body: unknown, now = Date.now()) {
	const b = (body ?? {}) as Record<string, unknown>;
	const uris = b.redirect_uris;
	if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECTS) {
		throw new OAuthError('invalid_redirect_uri', `Send 1 to ${MAX_REDIRECTS} redirect_uris.`);
	}
	if (!uris.every(allowedRedirect)) {
		throw new OAuthError('invalid_redirect_uri', 'Each redirect URI must be https, or http on localhost, with no fragment.');
	}
	const method = b.token_endpoint_auth_method;
	if (method !== undefined && method !== 'none') {
		throw new OAuthError('invalid_client_metadata', 'Only public clients are supported: token_endpoint_auth_method "none".');
	}
	// The name is the app's own claim. It is shown to the person as a claim, beside the address the code goes to.
	// It also goes into an email LessPane sends to whatever address was typed, so it must not be able to carry a
	// link or an address of its own: letters, digits, spaces and a little punctuation, nothing else.
	const name = cleanName(typeof b.client_name === 'string' ? b.client_name : '') || 'An unnamed app';
	const client_id = sign('oauth-client', { n: name, r: uris, t: Math.floor(now / 1000) });
	return {
		client_id,
		client_id_issued_at: Math.floor(now / 1000),
		client_name: name,
		redirect_uris: uris as string[],
		grant_types: ['authorization_code'],
		response_types: ['code'],
		token_endpoint_auth_method: 'none',
		scope: SCOPE
	};
}

export function readClient(clientId: string): Client | null {
	const c = verify<{ n: string; r: string[] }>('oauth-client', clientId, MAX_SIGNED);
	// Cleaned again on the way out: ids signed before the rule was tightened are still in apps' hands.
	return c && Array.isArray(c.r) ? { name: cleanName(String(c.n ?? '')) || 'An unnamed app', redirectUris: c.r } : null;
}

// ---------- The authorization request ----------

export type AuthRequest = {
	clientId: string;
	clientName: string;
	redirectUri: string;
	/** Where the code will be sent, as the person should read it: the host, or "an app on this computer". */
	redirectHost: string;
	state: string;
	challenge: string;
	resource: string;
};

/**
 * Checks an authorization request. Two kinds of failure: a bad client or redirect address is shown to the person
 * here and goes nowhere (`OAuthError`, never a redirect: that would send people to an address nobody vouched for);
 * anything else is the app's mistake and is described the same way, since there is no trusted address to return to
 * until the first two are right.
 */
export function readAuthRequest(params: URLSearchParams, origin: string): AuthRequest {
	const clientId = params.get('client_id') ?? '';
	const client = readClient(clientId);
	if (!client) throw new OAuthError('invalid_client', 'This app is not registered with LessPane, or its registration is damaged.');
	const redirectUri = params.get('redirect_uri') ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : '');
	if (!client.redirectUris.includes(redirectUri)) throw new OAuthError('invalid_redirect_uri', 'The app asked to be sent to an address it did not register.');
	if (params.get('response_type') !== 'code') throw new OAuthError('unsupported_response_type', 'Only response_type=code is supported.');
	const challenge = params.get('code_challenge') ?? '';
	if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
		throw new OAuthError('invalid_request', 'PKCE is required: send code_challenge with code_challenge_method=S256.');
	}
	const scope = params.get('scope');
	if (scope && !scope.split(' ').every((s) => s === SCOPE)) throw new OAuthError('invalid_scope', `The only scope is "${SCOPE}".`);
	// RFC 8707: a token is made for one resource. Clients that leave it out get the only one there is.
	const resource = params.get('resource') ?? resourceOf(origin);
	if (resource.replace(/\/$/, '') !== resourceOf(origin)) throw new OAuthError('invalid_target', `The only resource here is ${resourceOf(origin)}.`);
	const state = params.get('state') ?? '';
	if (state.length > 500) throw new OAuthError('invalid_request', 'state is too long.');
	const host = new URL(redirectUri);
	return {
		clientId,
		clientName: client.name,
		redirectUri,
		redirectHost: host.protocol === 'http:' ? 'an app on this computer' : host.host,
		state,
		challenge,
		resource: resourceOf(origin)
	};
}

// ---------- The emailed approval link ----------

type Approval = { e: string; n: string; c: string; r: string; s: string; k: string; x: number; j: string; b: string };

/** The cookie that ties an approval link to the browser that asked for it. */
export const BROWSER_COOKIE = 'lp_oauth_browser';
export const newBrowserKey = () => b64url(randomBytes(18));

/**
 * The value in the link LessPane emails: who asked, for which address, until when. Single use (see `spend`).
 *
 * It also carries a fingerprint of `browserKey`, a random value kept in a cookie by the browser that typed the
 * email address. Without that, anyone could start a sign-in for someone else's address from their own app and
 * hope the owner of the inbox presses Allow: the code would go to the stranger. With it, Allow only works in the
 * browser where the sign-in was started, so the person who approves is the person who asked.
 */
export function approvalToken(req: AuthRequest, email: string, browserKey: string, now = Date.now()): string {
	const a: Approval = { b: fingerprint(browserKey), e: email, n: req.clientName, c: fingerprint(req.clientId), r: req.redirectUri, s: req.state, k: req.challenge, x: now + APPROVAL_MINUTES * 60_000, j: b64url(randomBytes(12)) };
	return sign('oauth-approve', a);
}

export type PendingApproval = { email: string; clientName: string; redirectUri: string; redirectHost: string; id: string; expires: number };

/** What an approval link asks, or null when it is damaged or past its time. Reading it changes nothing. */
export function readApproval(token: string, now = Date.now()): (PendingApproval & { raw: Approval }) | null {
	const a = verify<Approval>('oauth-approve', token, MAX_SIGNED);
	if (!a || a.x < now) return null;
	const host = new URL(a.r);
	return { email: a.e, clientName: a.n, redirectUri: a.r, redirectHost: host.protocol === 'http:' ? 'an app on this computer' : host.host, id: a.j, expires: a.x, raw: a };
}

/** Is this the browser that started the sign-in? (`browserKey` is its cookie.) */
export function sameBrowser(pending: { raw: Approval }, browserKey: string | undefined): boolean {
	if (!browserKey || !pending.raw.b) return false;
	const a = Buffer.from(fingerprint(browserKey));
	const b = Buffer.from(pending.raw.b);
	return a.length === b.length && timingSafeEqual(a, b);
}

type Code = { e: string; n: string; c: string; r: string; k: string; x: number; j: string };

/** The person pressed Allow: the address to send them to, carrying a one-minute code for the app. */
export function approve(pending: PendingApproval & { raw: Approval }, now = Date.now()): string {
	const code: Code = { e: pending.email, n: pending.clientName, c: pending.raw.c, r: pending.redirectUri, k: pending.raw.k, x: now + CODE_SECONDS * 1000, j: b64url(randomBytes(12)) };
	const to = new URL(pending.redirectUri);
	to.searchParams.set('code', sign('oauth-code', code));
	if (pending.raw.s) to.searchParams.set('state', pending.raw.s);
	return to.toString();
}

/** The person pressed No: the address to send them to, telling the app so. */
export function deny(pending: PendingApproval & { raw: Approval }): string {
	const to = new URL(pending.redirectUri);
	to.searchParams.set('error', 'access_denied');
	to.searchParams.set('error_description', 'The person did not allow it.');
	if (pending.raw.s) to.searchParams.set('state', pending.raw.s);
	return to.toString();
}

// ---------- Tokens ----------

type Access = { sub: string; cn: string; aud: string; scope: string; iat: number; exp: number };

/** Marks a one-time value as used. Returns false if it was used before. Backed by the shared counter store. */
export type Spend = (kind: 'approval' | 'code', id: string) => Promise<boolean>;

/**
 * Trades an authorization code for an access token (RFC 6749 section 4.1.3, with PKCE). Every check that fails is
 * `invalid_grant`, which tells an attacker nothing about which one it was.
 */
export async function exchangeCode(form: URLSearchParams, origin: string, spend: Spend, now = Date.now()) {
	if (form.get('grant_type') !== 'authorization_code') throw new OAuthError('unsupported_grant_type', 'Only grant_type=authorization_code is supported. There are no refresh tokens: ask the person again.');
	const bad = () => new OAuthError('invalid_grant', 'The code is wrong, used, expired, or was made for another app or address.');
	const code = verify<Code>('oauth-code', form.get('code') ?? '', MAX_SIGNED);
	if (!code || code.x < now) throw bad();
	const clientId = form.get('client_id') ?? '';
	if (!readClient(clientId) || fingerprint(clientId) !== code.c) throw bad();
	if ((form.get('redirect_uri') ?? code.r) !== code.r) throw bad();
	const verifier = form.get('code_verifier') ?? '';
	if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw bad();
	const made = sha256(verifier);
	const want = Buffer.from(code.k, 'base64url');
	if (made.length !== want.length || !timingSafeEqual(made, want)) throw bad();
	const resource = form.get('resource');
	if (resource && resource.replace(/\/$/, '') !== resourceOf(origin)) throw new OAuthError('invalid_target', `The only resource here is ${resourceOf(origin)}.`);
	// Last, and only for a code that was otherwise right: a code works once.
	if (!(await spend('code', code.j))) throw bad();

	const iat = Math.floor(now / 1000);
	const access: Access = { sub: code.e, cn: code.n, aud: resourceOf(origin), scope: SCOPE, iat, exp: iat + ACCESS_SECONDS };
	return { access_token: sign('oauth-access', access), token_type: 'Bearer', expires_in: ACCESS_SECONDS, scope: SCOPE };
}

/** Who a verified agent acts for: the email address its person proved, and the app's own name for itself. */
export type Verified = { email: string; client: string };

/** Reads a bearer token made for this site's MCP endpoint. Null for anything else, including another site's. */
export function readAccessToken(token: string, origin: string, now = Date.now()): Verified | null {
	const a = verify<Access>('oauth-access', token, MAX_SIGNED);
	if (!a || a.aud !== resourceOf(origin) || a.exp * 1000 < now || a.scope !== SCOPE || !a.sub) return null;
	return { email: a.sub, client: a.cn };
}
