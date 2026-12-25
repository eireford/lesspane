<script lang="ts">
	import { enhance } from '$app/forms';
	import { business } from '#lib/config.ts';
	import type { ActionData, PageData } from './$types';

	// Step one of letting an AI assistant act for you: say which email address is yours. The app's name is the
	// app's own claim, so the page shows it as one, beside the address the result will be sent to.
	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
	<title>Let your assistant act for you · {business.name}</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<section class="card oauth">
	{#if data.problem}
		<h1>This sign-in link doesn't work</h1>
		<p>{data.problem}</p>
		<p class="muted">Nothing was shared. Go back to your assistant and try connecting {business.name} again.</p>
	{:else if form?.sent}
		<h1>Check your email</h1>
		<p>
			If <strong>{form.sent}</strong> can receive mail, a message from {business.name} is on its way. Open it and press
			the link within {data.minutes} minutes, <strong>in this same browser</strong>, to finish.
		</p>
		<p class="muted">Nothing is shared with the assistant until you do. You can close this page.</p>
	{:else if data.app}
		<h1>Let your assistant act for you</h1>
		<p>
			An app that calls itself <strong>{data.app.name}</strong> wants to see and manage your {business.name} bookings.
			It will be told the result at <strong>{data.app.host}</strong>.
		</p>
		<p>Enter the email address you book with. We'll email it a link, so only someone who can read that inbox can say yes.</p>
		<form method="POST" use:enhance>
			<label for="email">Your email</label>
			<input id="email" name="email" type="email" autocomplete="email" required maxlength="200" value={form?.email ?? ''} />
			{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
			<button class="btn" type="submit">Email me the link</button>
		</form>
		<p class="muted">
			No account and no password. Saying yes lasts an hour, and never lets the assistant book without your own
			confirmation by email.
			{#if data.demo}{business.name} is a demo: bookings here are not real.{/if}
		</p>
	{/if}
</section>

<style>
	.oauth {
		max-width: 34rem;
		margin: 1.5rem auto;
	}

	form {
		display: grid;
		gap: 8px;
		margin: 14px 0;
	}

	label {
		font-weight: 650;
	}

	input {
		min-height: 44px;
		padding: 0 12px;
		font: inherit;
		border: 1.5px solid var(--line);
		border-radius: 10px;
	}

	.error {
		margin: 0;
		color: #b42318;
	}

	p {
		line-height: 1.55;
	}
</style>
