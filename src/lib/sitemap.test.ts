import { describe, expect, it } from 'vitest';
import { SITEMAP_PATHS, sitemapXml } from './sitemap';

describe('sitemap.xml', () => {
	it('lists the public pages under the site’s own address, and nothing private', () => {
		const xml = sitemapXml('https://lesspane.com');
		expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
		for (const path of SITEMAP_PATHS) expect(xml).toContain(`<loc>https://lesspane.com${path}</loc>`);
		expect(xml).not.toMatch(/\/(admin|manage|confirm|api)\b/);
	});
});
