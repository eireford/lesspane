import { securityTxt } from '#lib/security-txt.ts';
import type { RequestHandler } from './$types';

// RFC 9116: where to report a security problem. The words are in src/lib/security-txt.ts.
export const GET: RequestHandler = ({ url }) =>
	new Response(securityTxt(url.origin), {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' }
	});
