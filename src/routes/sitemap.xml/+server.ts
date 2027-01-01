import { sitemapXml } from '#lib/sitemap.ts';
import type { RequestHandler } from './$types';

// Staging serves the same list under its own address; it's noindex anyway.
export const GET: RequestHandler = ({ url }) =>
	new Response(sitemapXml(url.origin), {
		headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' }
	});
