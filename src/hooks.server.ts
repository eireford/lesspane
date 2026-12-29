import * as env from '$app/env/private';
import { redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { createHash, timingSafeEqual } from 'node:crypto';
import { agentMay, auditLine, bearerToken, claimsBearer, mayUseCrewPage, principalFor, wwwAuthenticate } from '#lib/server/admin-access.ts';
import { verifyAgentToken, type AgentCheck } from '#lib/server/agent-token.ts';
import { refusedSignIn } from '#lib/server/security-events.ts';
import { SESSION_COOKIE, readSession } from '#lib/server/session.ts';

const digest = (s: string) => createHash('sha256').update(s).digest();
const sameSecret = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/**
 * The owner pages (/admin) have three ways in (rules in #lib/server/admin-access.ts):
 *   Authorization: Bearer → an AI agent: a Google ID token for a service account in ADMIN_AGENTS, for this site
 *                           (ADMIN_AGENT_AUDIENCE). Read-only plus the screenshot test. See docs/agent-admin.md.
 *   GOOGLE_CLIENT_ID set  → Google sign-in (/auth/login), only for ADMIN_EMAILS. Used on Cloud Run.
 *   otherwise             → HTTP Basic auth with ADMIN_PASSWORD (any username). Handy for local development.
 */
function adminAuthorized(header: string | null, password: string): boolean {
	if (!header?.startsWith('Basic ')) return false;
	const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
	const pass = decoded.slice(decoded.indexOf(':') + 1);
	return sameSecret(pass, password);
}

const isAdminPath = (path: string) => path === '/admin' || path.startsWith('/admin/');
/** The crew's page: today's and tomorrow's visits. Crew and owners, by Google sign-in (or the password locally). */
const isCrewPath = (path: string) => path === '/crew' || path.startsWith('/crew/');

function originOf(url: string): string | null {
	try {
		return new URL(url).origin;
	} catch {
		return null;
	}
}

/** RFC 6750 error for a bearer request: 401 for a missing or bad token, 403 for a good token without the right. */
function bearerError(status: 401 | 403, description: string): Response {
	const error = status === 401 ? 'invalid_token' : 'insufficient_scope';
	return new Response(JSON.stringify({ error, error_description: description }), {
		status,
		headers: {
			'content-type': 'application/json',
			'cache-control': 'no-store',
			'WWW-Authenticate': wwwAuthenticate(error, description)
		}
	});
}

async function agentRequest(event: RequestEvent, resolve: Parameters<Handle>[0]['resolve']): Promise<Response> {
	const { method } = event.request;
	const path = event.url.pathname;
	const header = event.request.headers.get('authorization');
	const token = bearerToken(header);
	const audience = env.ADMIN_AGENT_AUDIENCE;
	// Belt and braces: the configured audience must be the address this request came to, so a site set up with the
	// wrong one (production with staging's) refuses every agent rather than accepting another site's tokens.
	const check: AgentCheck = !token
		? ({ ok: false, reason: 'malformed Authorization header' } as const)
		: audience && originOf(audience) !== event.url.origin
			? ({ ok: false, reason: `agents must use ${originOf(audience)}` } as const)
			: await verifyAgentToken(token, { audience, agents: env.ADMIN_AGENTS });
	if (!check.ok) {
		console.warn(auditLine({ outcome: 'refused', method, path, email: check.email, reason: check.reason, status: 401 }));
		await refusedSignIn({ header, method, path, reason: check.reason, email: check.email });
		return bearerError(401, check.reason);
	}
	if (!agentMay(method, path)) {
		console.warn(auditLine({ outcome: 'refused', method, path, email: check.email, reason: 'not allowed for agents', status: 403 }));
		await refusedSignIn({ header, method, path, reason: 'not allowed for agents', email: check.email });
		return bearerError(403, 'agents may read /admin and start the screenshot test; everything else is the owner’s');
	}
	event.locals.admin = check.email;
	event.locals.adminKind = 'agent';
	console.log(auditLine({ outcome: 'allowed', method, path, email: check.email }));
	const response = withHeaders(await resolve(event));
	setHeader(response, 'cache-control', 'no-store');
	return response;
}

export const handle: Handle = async ({ event, resolve }) => {
	if (isAdminPath(event.url.pathname)) {
		const authorization = event.request.headers.get('authorization');
		// A bearer token is checked and either used or refused: never quietly ignored for another way in.
		if (claimsBearer(authorization)) return agentRequest(event, resolve);

		if (env.GOOGLE_CLIENT_ID) {
			const email = readSession(event.cookies.get(SESSION_COOKIE), env.SESSION_SECRET ?? '');
			// Re-check the allow-lists each time, so removing an address takes effect immediately.
			const who = email ? principalFor(email, env.ADMIN_EMAILS, env.ADMIN_AGENTS, env.CREW_EMAILS) : null;
			if (!who) redirect(303, `/auth/login?next=${encodeURIComponent(event.url.pathname)}`);
			// The crew has one page, and it isn't here.
			if (who.kind === 'crew') redirect(303, '/crew');
			// Agent sessions only come from the screenshot test's own browser (runner.ts), and keep agent rules.
			if (who.kind === 'agent' && !agentMay(event.request.method, event.url.pathname)) {
				return new Response('Agents can only read this page.', { status: 403 });
			}
			event.locals.admin = who.email;
			event.locals.adminKind = who.kind;
			return withHeaders(await resolve(event));
		}
		const password = env.ADMIN_PASSWORD;
		if (!password) return new Response('Not found', { status: 404 });
		if (!adminAuthorized(authorization, password)) {
			return new Response('Authentication required', {
				status: 401,
				headers: { 'WWW-Authenticate': 'Basic realm="LessPane admin", charset="UTF-8"' }
			});
		}
		event.locals.adminKind = 'owner';
	}

	if (isCrewPath(event.url.pathname)) {
		if (env.GOOGLE_CLIENT_ID) {
			const email = readSession(event.cookies.get(SESSION_COOKIE), env.SESSION_SECRET ?? '');
			// Checked against the lists on every request, so taking someone off CREW_EMAILS works at once.
			const who = email ? principalFor(email, env.ADMIN_EMAILS, env.ADMIN_AGENTS, env.CREW_EMAILS) : null;
			if (!mayUseCrewPage(who)) redirect(303, '/auth/login?next=/crew');
			event.locals.admin = who.email;
			event.locals.adminKind = who.kind;
		} else {
			const password = env.ADMIN_PASSWORD;
			if (!password) return new Response('Not found', { status: 404 });
			if (!adminAuthorized(event.request.headers.get('authorization'), password)) {
				return new Response('Authentication required', {
					status: 401,
					headers: { 'WWW-Authenticate': 'Basic realm="LessPane admin", charset="UTF-8"' }
				});
			}
			event.locals.adminKind = 'owner';
		}
	}

	return withHeaders(await resolve(event));
};

function setHeader(response: Response, name: string, value: string) {
	try {
		response.headers.set(name, value);
	} catch {
		// Some responses have immutable headers; skip them.
	}
}

function withHeaders(response: Response): Response {
	setHeader(response, 'X-Content-Type-Options', 'nosniff');
	setHeader(response, 'Referrer-Policy', 'strict-origin-when-cross-origin');
	setHeader(response, 'X-Frame-Options', 'DENY');
	// Content-Security-Policy comes from vite.config.ts (SvelteKit adds the nonces). No includeSubDomains: a Google
	// Workspace mail.<domain> alias is plain http.
	setHeader(response, 'Strict-Transport-Security', 'max-age=31536000');
	setHeader(response, 'Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
	setHeader(response, 'Cross-Origin-Opener-Policy', 'same-origin');
	// Keep the staging site (lesspane.net) out of search results.
	if (env.APP_ENV === 'staging') setHeader(response, 'X-Robots-Tag', 'noindex, nofollow');
	return response;
}
