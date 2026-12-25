<script lang="ts">
	import { enhance } from '$app/forms';
	import RequestCard from '#lib/components/RequestCard.svelte';
	import { retention } from '#lib/config.ts';
	import { displayName } from '#lib/contact.ts';
	import { groupRequests } from '#lib/request-groups.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const groups = $derived(groupRequests(data.requests));
</script>

<svelte:head>
	<title>Requests · LessPane admin</title>
</svelte:head>

<h1>Requests</h1>
<p class="muted">The {data.requests.length} most recent, with what needs you first.</p>
{#if data.readOnly}
	<p class="card muted">You're reading as an AI agent: customers' contact details are masked, and only the owner can change a request.</p>
{/if}

{#each groups as g (g.id)}
<details class="group" open={g.id !== 'past'}>
	<summary><strong>{g.title}</strong> <span class="n">{g.requests.length}</span> <small class="muted">{g.hint}</small></summary>
{#each g.requests as r (r.id)}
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
			{#if r.status === 'done' || r.status === 'cancelled'}
				<details class="delete">
					<summary>Delete…</summary>
					<form method="POST" action="?/delete" use:enhance>
						<input type="hidden" name="id" value={r.id} />
						<p class="muted">
							Removes this request and the customer's details for good, for a customer who asks. Finished requests are
							deleted on their own {retention.finishedMonths} months after the visit day.
						</p>
						<label><input type="checkbox" name="sure" required /> Yes, delete it. This can't be undone.</label>
						<button class="btn ghost" type="submit">Delete this request</button>
					</form>
				</details>
			{/if}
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
{/each}
</details>
{:else}
	<p class="card muted">No requests yet.</p>
{/each}

<style>
	.group {
		margin: 0 0 8px;
	}

	/* A flex summary loses the browser's own triangle, so draw one that turns when the group opens. */
	.group > summary::before {
		content: '›';
		display: inline-block;
		width: 0.7em;
		color: var(--ink-soft);
		transition: transform 0.15s ease;
	}

	.group[open] > summary::before {
		transform: rotate(90deg);
	}

	.group > summary {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 8px;
		margin: 14px 0 8px;
		font-family: var(--hand);
		font-size: 1.3rem;
		cursor: pointer;
	}

	.group > summary strong {
		font-weight: 400;
	}

	.group > summary small {
		font-family: system-ui, sans-serif;
		font-size: 0.85rem;
	}

	.n {
		font-family: system-ui, sans-serif;
		font-size: 0.9rem;
		color: var(--ink-soft);
	}

	.status-form {
		display: contents;
	}

	.call {
		min-height: 44px;
	}

	/* Deleting is rare and final: folded away, and it takes a tick and a button. */
	.delete {
		flex-basis: 100%;
		font-size: 0.9rem;
	}

	.delete summary {
		cursor: pointer;
		color: var(--ink-soft);
		min-height: 32px;
		display: flex;
		align-items: center;
	}

	.delete label {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
	}

	.delete p {
		margin: 4px 0;
	}

	.checked label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
	}
</style>
