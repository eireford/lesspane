import { json } from '@sveltejs/kit';
import { protectedResourceMetadata } from '#lib/server/oauth.ts';
import { open, preflight } from '#lib/server/oauth-http.ts';
import type { RequestHandler } from './$types';

// RFC 9728: who issues tokens for the MCP server. Clients ask at the root and at the path of the resource
// (/.well-known/oauth-protected-resource/mcp), so both answer; any other path is not a resource here.
export const GET: RequestHandler = ({ url, params }) => {
	if (params.rest && params.rest !== 'mcp') return json({ error: 'not_found' }, { status: 404, headers: open });
	return json(protectedResourceMetadata(url.origin), { headers: { ...open, 'cache-control': 'public, max-age=3600' } });
};
export const OPTIONS: RequestHandler = preflight;
