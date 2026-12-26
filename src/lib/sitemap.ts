/**
 * The public pages search engines should know (served at /sitemap.xml, which robots.txt names). Private and
 * per-customer pages (/admin, /manage, /confirm, /quote/thanks) stay out, as robots.txt disallows them.
 */
export const SITEMAP_PATHS = ['/', '/quote', '/built', '/agents', '/agents/demo', '/owner/assistant', '/video', '/deck', '/evals', '/trust', '/contact', '/privacy'] as const;

export function sitemapXml(origin: string): string {
	const urls = SITEMAP_PATHS.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
