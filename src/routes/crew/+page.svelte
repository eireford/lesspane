<script lang="ts">
	import CrewList from '#lib/components/CrewList.svelte';
	import type { ActionData, PageData } from './$types';

	// The crew's page (rules in +page.server.ts and #lib/server/admin-access.ts).
	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
	<title>LessPane · Crew</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<header class="top">
	<h1>Today's visits</h1>
	{#if data.who}
		<form method="POST" action="/auth/logout">
			<span class="muted">{data.who}</span>
			<button class="link" type="submit">Sign out</button>
		</form>
	{/if}
</header>

{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<CrewList visits={data.visits} today={data.today} />

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 14px;
	}

	h1 {
		margin: 0;
		font-family: var(--hand);
		font-weight: 400;
		font-size: 2rem;
	}

	.top form {
		font-size: 0.85rem;
	}

	.link {
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		color: var(--brand);
		text-decoration: underline;
		cursor: pointer;
	}

	.error {
		color: var(--danger);
	}
</style>
