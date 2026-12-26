<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import ChatPanel from '#lib/components/ChatPanel.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { business } from '#lib/config.ts';
	import { appVersion } from '#lib/version.ts';

	const showcase = business.showcase;

	let { children }: { children: Snippet } = $props();
</script>

<header class="site-header">
	<div class="wrap bar">
		<a href="/" class="brand" aria-label="LessPane home">
			<img src="/icon.svg" alt="" width="30" height="30" />
			<span>LessPane</span>
		</a>
		<span class="tagline">Eastern Shore window cleaning</span>
	</div>
</header>

{#if showcase.enabled}
	<aside class="showcase" aria-label="About this demo">
		<strong>Demo</strong> by <a href={showcase.builtByUrl}>{showcase.builtBy}</a>. Bookings here are not real.
		<!-- Short labels: on a phone this bar sits above every page, so it should take three lines, not six. -->
		<span class="peek">
			<a href="/owner">Owner's side</a> · <a href="/owner/crew">Crew's page</a> · <a href="/owner/assistant">Back-office assistant</a> ·
			<a href="/built">How it's built</a> · <a href="/agents/demo">AI booking demo</a>
		</span>
	</aside>
{/if}

<main class="wrap">
	{@render children()}
</main>

<footer class="wrap site-footer muted">
	{#if page.url.pathname !== '/' && !page.url.pathname.startsWith('/admin')}
		<!-- Back to the landing page with nothing chosen: a plain link drops the quote's query string and state -->
		<a class="start-over" href="/" data-sveltekit-reload><Icon name="undo" size={18} /> Start over</a>
	{/if}
	<p>LessPane · Eastern Shore, MD · <a href="mailto:{business.contactEmail}">{business.contactEmail}</a> · <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a>{#if showcase.enabled} · <a href="/trust">Trust</a>{/if}</p>
	<p class="version">Version {appVersion}</p>
	{#if showcase.enabled}
		<p>
			Built by <a href={showcase.builtByUrl}>{showcase.builtBy}</a> ·
			<a href="/owner">The owner's side</a> ·
			<a href="/owner/crew">The crew's page</a> ·
			<a href="/owner/assistant">Back-office assistant</a> ·
			<a href="/built">How it's built</a> ·
			<a href="/agents/demo">Booking by AI assistant</a> ·
			<a href={showcase.sourceUrl}>Source on GitHub</a> ·
			<a href={showcase.practice.url}>{showcase.practice.name}</a>
		</p>
	{/if}
</footer>

{#if !page.url.pathname.startsWith('/admin')}
	<ChatPanel />
{/if}

<style>
	.site-header {
		background: var(--paper);
		border-bottom: 1px solid var(--line);
		position: sticky;
		top: 0;
		z-index: 10;
		padding-top: env(safe-area-inset-top);
	}

	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 60px;
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		font-weight: 750;
		font-size: 1.15rem;
		color: var(--ink);
		text-decoration: none;
	}

	.brand img {
		border-radius: 7px;
	}

	.tagline {
		font-size: 0.85rem;
		color: var(--ink-soft);
	}

	.showcase {
		margin: 0;
		padding: 6px 12px;
		background: var(--highlight);
		border-bottom: 1px solid var(--line);
		color: var(--ink);
		font-size: 0.9rem;
		text-align: center;
	}

	.peek {
		display: block;
		font-weight: 600;
	}

	/* Each link stays on one line, so a narrow screen wraps between links, not inside one. */
	.peek a {
		white-space: nowrap;
	}

	@media (max-width: 359px) {
		.peek a {
			white-space: normal;
		}
	}

	@media (max-width: 520px) {
		.showcase {
			font-size: 0.82rem;
		}
	}

	main {
		padding-top: 24px;
		padding-bottom: 40px;
	}

	.site-footer {
		font-size: 0.9rem;
		/* Room for the floating chat button. */
		padding-bottom: calc(84px + env(safe-area-inset-bottom));
	}

	.version {
		font-size: 0.8rem;
	}

	.start-over {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		margin: 8px 0 18px;
		padding: 10px;
		border: 1.5px dashed var(--line);
		border-radius: var(--sketchy);
		font-family: var(--hand);
		font-size: 1.2rem;
		color: var(--ink-soft);
		text-decoration: none;
	}

	.start-over:hover {
		color: var(--ink);
		border-color: var(--ink);
	}
</style>
