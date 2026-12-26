// Lint rules: the recommended sets for JavaScript, TypeScript and Svelte, nothing stricter. Type errors are
// svelte-check's job (`npm run check`); this catches what a type checker doesn't (unused code, unsafe patterns).
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
	{ ignores: ['build/', '.svelte-kit/', 'node_modules/', '.shots/', '.data/', 'static/'] },
	js.configs.recommended,
	...ts.configs.recommended,
	...svelte.configs.recommended,
	{ languageOptions: { globals: { ...globals.browser, ...globals.node, __APP_VERSION__: 'readonly' } } },
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: ['.svelte'] } }
	},
	{
		rules: {
			'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
			'no-empty': ['error', { allowEmptyCatch: true }],
			// JSON from outside (MCP answers, the DevTools protocol) is typed `any` on purpose and narrowed where used.
			'@typescript-eslint/no-explicit-any': 'off',
			// Each svelte-ignore here carries its reason after a colon, which this rule reads as more rule names.
			'svelte/no-unused-svelte-ignore': 'off',
			// {' · '} keeps the spaces around the dot, which plain text between tags would lose.
			'svelte/no-useless-mustaches': 'off',
			// The site is served from the root of its domain, so plain href="/quote" links are right.
			'svelte/no-navigation-without-resolve': 'off',
			// The lists on these pages are rendered once and never reordered; keys would add nothing.
			'svelte/require-each-key': 'off'
		}
	}
);
