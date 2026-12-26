<script lang="ts">
	import { enhance } from '$app/forms';
	import { business } from '#lib/config.ts';
	import type { ActionData, PageData } from './$types';

	// Step two: the person, having opened the link from their email, reads who is asking and says yes or no.
	let { data, form }: { data: PageData; form: ActionData } = $props();

	// The answer goes back to the app at the address it registered. Going there from script, with a plain link as
	// the fallback, keeps the page inside the content security policy.
	$effect(() => {
		if (form?.go) window.location.replace(form.go);
	});
</script>

<svelte:head>
	<title>Allow your assistant? · {business.name}</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<section class="card oauth">
	{#if form?.go}
		<h1>{form.allowed ? 'Allowed' : 'Not allowed'}</h1>
		<p>Taking you back to your assistant. <a href={form.go}>Continue</a> if nothing happens.</p>
	{:else if data.problem || form?.message}
		<h1>{data.elsewhere ? 'Open this in your other browser' : "This link doesn't work any more"}</h1>
		<p>{data.problem ?? form?.message}</p>
	{:else if data.ask}
		<h1>Allow your assistant?</h1>
		<p>
			An app that calls itself <strong>{data.ask.app}</strong> asks to act for <strong>{data.ask.email}</strong> at
			{business.name}. The answer goes to <strong>{data.ask.host}</strong>.
		</p>
		<ul>
			<li>It may see this address's bookings, and ask for, move or cancel a visit for it.</li>
			<li>A visit it asks for goes straight to {business.name}, with no second email for you to answer. You are emailed each time, with a link to change or cancel.</li>
			<li>It lasts {data.ask.hours === 1 ? 'one hour' : `${data.ask.hours} hours`}. After that it has to ask again.</li>
		</ul>
		<p class="muted">Only say yes if you just asked your assistant to connect to {business.name}. If you didn't, press No.</p>
		<div class="buttons">
			<form method="POST" action="?/allow&t={encodeURIComponent(data.t ?? '')}" use:enhance>
				<button class="btn" type="submit">Allow</button>
			</form>
			<form method="POST" action="?/deny&t={encodeURIComponent(data.t ?? '')}" use:enhance>
				<button class="btn ghost" type="submit">No, this wasn't me</button>
			</form>
		</div>
		{#if data.demo}<p class="muted">{business.name} is a demo: bookings here are not real.</p>{/if}
	{/if}
</section>

<style>
	.oauth {
		max-width: 34rem;
		margin: 1.5rem auto;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin: 14px 0;
	}

	p,
	li {
		line-height: 1.55;
	}
</style>
