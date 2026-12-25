import { json } from '@sveltejs/kit';
import { authorizationServerMetadata } from '#lib/server/oauth.ts';
import { open, preflight } from '#lib/server/oauth-http.ts';
import type { RequestHandler } from './$types';

// RFC 8414: the authorization server's endpoints (src/lib/server/oauth.ts).
export const GET: RequestHandler = ({ url }) => json(authorizationServerMetadata(url.origin), { headers: { ...open, 'cache-control': 'public, max-age=3600' } });
export const OPTIONS: RequestHandler = preflight;
