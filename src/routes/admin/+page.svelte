<script lang="ts">
	import { enhance } from '$app/forms';
	import RequestCard from '#lib/components/RequestCard.svelte';
	import { displayName } from '#lib/contact.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>Requests · LessPane admin</title>
</svelte:head>

<h1>Requests</h1>
<p class="muted">{data.requests.length} most recent, newest first.</p>
{#if data.readOnly}
	<p class="card muted">You're reading as an AI agent: customers' contact details are masked, and only the owner can change a request.</p>
{/if}

{#each data.requests as r (r.id)}
	<RequestCard {r}>
		{#if data.readOnly}
			<span class="muted">Status: {r.status}</span>
		{:else if r.status === 'awaiting_customer'}
			<span class="muted">Nothing to do until the customer confirms.</span>
		{:else}
			<form method="POST" action="?/status" use:enhance class="status-form">
				<input type="hidden" name="id" value={r.id} />
				<select name="status" aria-label="Status for {displayName(r)}">
					{#each data.statuses as s}
						<option value={s} selected={s === r.status}>{s}</option>
					{/each}
				</select>
				<button class="btn ghost" type="submit">Update</button>
			</form>
			{#if r.source === 'agent' && r.status !== 'cancelled'}
				{#if r.phone}<a class="btn ghost call" href="tel:{r.phone}">Call</a>{/if}
				<form method="POST" action="?/checked" use:enhance class="checked">
					<input type="hidden" name="id" value={r.id} />
					<label>
						<input type="checkbox" name="checked" checked={!!r.phone_checked_at} onchange={(e) => e.currentTarget.form?.requestSubmit()} />
						Checked by phone
					</label>
					<noscript><button class="btn ghost" type="submit">Save</button></noscript>
				</form>
			{/if}
		{/if}
	</RequestCard>
{:else}
	<p class="card muted">No requests yet.</p>
{/each}

<style>
	.status-form {
		display: contents;
	}

	.call {
		min-height: 44px;
	}

	.checked label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
	}
</style>
