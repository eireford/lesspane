import { json } from '@sveltejs/kit';
import { allowAgentRequest, tooMany } from '#lib/server/agent-api.ts';
import { OAuthError, registerClient } from '#lib/server/oauth.ts';
import { oauthError, open, preflight } from '#lib/server/oauth-http.ts';
import type { RequestHandler } from './$types';

// RFC 7591 dynamic client registration for MCP clients. Nothing is stored: the client id is the registration,
// signed (oauth.ts). Counts toward the agents' per-minute limit.
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	if (!(await allowAgentRequest(request, getClientAddress))) return tooMany();
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return oauthError(new OAuthError('invalid_client_metadata', 'Send a JSON object.'));
	}
	try {
		return json(registerClient(body), { status: 201, headers: open });
	} catch (e) {
		if (e instanceof OAuthError) return oauthError(e);
		throw e;
	}
};
export const OPTIONS: RequestHandler = preflight;
