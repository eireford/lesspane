import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITEMAP_PATHS } from './sitemap';
import { appCredit } from './agent-guide';

// Every page in the sitemap uses the Seo component (lib/components/Seo.svelte) with its own path, title and
// description; no two say the same thing; nothing noindex is in the sitemap.
const fileFor = (path: string) => `src/routes${path === '/' ? '' : path}/+page.svelte`;
const seoTag = (path: string) => readFileSync(fileFor(path), 'utf8').match(/<Seo\b[\s\S]*?\/>/)?.[0] ?? '';
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}=(?:"([^"]*)"|\\{\`([^\`]*)\`\\})`))?.slice(1).find(Boolean) ?? '';

describe('search metadata', () => {
	it.each(SITEMAP_PATHS.map((p) => [p]))('%s has its own Seo tag', (path) => {
		const tag = seoTag(path);
		expect(tag, `no <Seo> in ${fileFor(path)}`).not.toBe('');
		expect(attr(tag, 'path')).toBe(path);
		expect(attr(tag, 'title').length).toBeGreaterThan(10);
		expect(attr(tag, 'title').length).toBeLessThanOrEqual(65);
		expect(attr(tag, 'description').length).toBeGreaterThanOrEqual(70);
		expect(attr(tag, 'description').length).toBeLessThanOrEqual(170);
		expect(tag).not.toMatch(/\bnoindex\b/);
	});

	it('never repeats a title or description', () => {
		const tags = SITEMAP_PATHS.map(seoTag);
		const titles = tags.map((t) => attr(t, 'title'));
		const descriptions = tags.map((t) => attr(t, 'description'));
		expect(new Set(titles).size).toBe(titles.length);
		expect(new Set(descriptions).size).toBe(descriptions.length);
	});

	it('leaves the site-wide description out of app.html, so each page’s own is the only one', () => {
		expect(readFileSync('src/app.html', 'utf8')).not.toContain('name="description"');
	});

	it('credits the builder while LessPane is a showcase, and says it is a demo', () => {
		const credit = appCredit('https://lesspane.com');
		expect(credit).toMatchObject({ '@type': 'WebApplication', creator: { name: 'Eire Ford' }, publisher: { name: 'We Do Compute' } });
		expect(credit?.description).toContain('working demo');
	});
});
