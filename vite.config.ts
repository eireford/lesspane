import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** The release version from package.json, shown in the footer of every page. */
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
	define: { __APP_VERSION__: JSON.stringify(version) },
	plugins: [
		sveltekit({
			preprocess: vitePreprocess(),
			// Produces a standalone Node server in ./build, run with `node build` (Cloud Run container).
			adapter: adapter(),
			// Content-Security-Policy for every page. SvelteKit adds a nonce (or a hash, on prerendered pages) for its own
			// scripts, so script-src needs nothing else. Styles keep 'unsafe-inline' for Svelte's style: directives (with
			// it, SvelteKit adds no style nonce). Other headers are set in src/hooks.server.ts.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
					'font-src': ['self', 'https://fonts.gstatic.com'],
					'img-src': ['self', 'data:', 'blob:'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none'],
					// Violations are posted to src/routes/csp-report and counted in the daily digest (wedocompute-com).
					'report-uri': ['/csp-report']
				}
			}
		})
	],
	test: {
		include: ['src/**/*.test.ts']
	}
});
