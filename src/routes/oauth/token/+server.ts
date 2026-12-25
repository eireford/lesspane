import { json } from '@sveltejs/kit';
import { allowAgentRequest, tooMany } from '#lib/server/agent-api.ts';
import { OAuthError, exchangeCode } from '#lib/server/oauth.ts';
import { oauthError, open, preflight, spend } from '#lib/server/oauth-http.ts';
import type { RequestHandler } from './$types';

// The token endpoint: an authorization code and its PKCE verifier in, a one-hour access token out (oauth.ts).
// OAuth sends this as a form. SvelteKit refuses form posts from other origins before any route runs, which is
// right for the site's own forms and wrong for this endpoint, so server.js relabels its content type on the way
// in (see there); the body is the same form either way. JSON is accepted too.
export const POST: RequestHandler = async ({ request, url, getClientAddress }) => {
	if (!(await allowAgentRequest(request, getClientAddress))) return tooMany();
	const text = await request.text();
	let form: URLSearchParams;
	if ((request.headers.get('content-type') ?? '').includes('json')) {
		try {
			form = new URLSearchParams(Object.entries(JSON.parse(text) as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
		} catch {
			return oauthError(new OAuthError('invalid_request', 'Send a form or a JSON object.'));
		}
	} else {
		form = new URLSearchParams(text);
	}
	try {
		return json(await exchangeCode(form, url.origin, spend), { headers: { ...open, pragma: 'no-cache' } });
	} catch (e) {
		if (e instanceof OAuthError) return oauthError(e);
		throw e;
	}
};
export const OPTIONS: RequestHandler = preflight;
