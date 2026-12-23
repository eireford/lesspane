<script lang="ts">
	import CrewList from '#lib/components/CrewList.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Seo from '#lib/components/Seo.svelte';
	import type { PageData } from './$types';

	// The demo's crew view. "Mark done" changes this page only; nothing is saved.
	let { data }: { data: PageData } = $props();
	let finished = $state<string[]>([]);
	const visits = $derived(data.visits.map((v) => (finished.includes(v.id) ? { ...v, status: 'done' as const } : v)));
</script>

<Seo
	path="/owner/crew"
	title="What the crew sees · LessPane demo"
	description="The crew's page in the LessPane demo: today's and tomorrow's confirmed visits with everything the job needs, and none of the owner's other pages."
/>

<section class="intro">
	<p class="step">Demo · the crew</p>
	<h1>What the crew sees.</h1>
	<p>
		The people on the truck sign in with Google and get one page: today's and tomorrow's confirmed visits, with everything the
		job needs: where to go, who to ask for and their phone number, what the job is, what to collect, and a button to mark it
		done. They don't get the rest of the owner's pages.
	</p>
	<p class="note" role="note">
		<Icon name="info" size={18} />
		<span>These visits are made up, and marking one done changes this page only. The real page is behind sign-in.</span>
	</p>
</section>

<CrewList {visits} today={data.today} onDone={(id) => finished.push(id)} />

<p class="links">
	<a href="/owner">The owner's side <Icon name="right" size={18} /></a>
	<a href="/built">How it's built <Icon name="right" size={18} /></a>
</p>

<style>
	.intro {
		margin-bottom: 20px;
	}

	.step {
		margin: 0;
		font-size: 0.8rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}

	h1 {
		margin: 0 0 6px;
		font-family: var(--hand);
		font-weight: 400;
		font-size: 2rem;
	}

	.intro p {
		color: var(--ink-soft);
	}

	.note {
		display: flex;
		gap: 8px;
		padding: 10px 12px;
		border: 1.5px dashed var(--accent);
		border-radius: var(--sketchy);
		font-size: 0.9rem;
	}

	.note :global(svg) {
		flex: none;
		margin-top: 2px;
		color: var(--accent);
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 12px 20px;
		font-family: var(--hand);
		font-size: 1.25rem;
	}

	.links a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
</style>
