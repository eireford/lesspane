<script lang="ts">
	import type { Snippet } from 'svelte';
	import { business, pricing, serviceLabels, timeWindowLabels } from '#lib/config.ts';
	import { displayName, place } from '#lib/contact.ts';
	import { formatUsd } from '#lib/pricing.ts';
	import type { QuoteRequest } from '#lib/server/store.ts';

	// One booking request as the owner sees it: on /admin with a status form, and on the demo's owner view
	// (/owner) with sample requests. `children` is the status control under the details. Requests from outside
	// AI agents say so; those still waiting for the customer's own confirmation are dimmed.
	let { r, children }: { r: QuoteRequest; children?: Snippet } = $props();

	/** "Thu, Dec 24": the visit day as an owner reads it. The stored date is a plain day, so no time zone applies. */
	const visitDay = (iso: string) =>
		new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

	const received = (iso: string) =>
		new Date(iso).toLocaleString('en-US', {
			timeZone: business.timeZone,
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});

	/** Who changed a request, as the history names them. */
	const actorLabels = { customer: 'Customer', owner: 'Owner', crew: 'Crew', agent: 'AI agent', system: 'LessPane' } as const;
</script>

<article class="card request" class:waiting={r.status === 'awaiting_customer'} data-source={r.source ?? 'web'}>
	<header>
		<strong>{displayName(r)}</strong>
		<span class="badge status-{r.status}">{r.status === 'awaiting_customer' ? 'awaiting customer' : r.status}</span>
	</header>
	{#if r.source === 'agent'}
		<p class="via agent">
			<span class="tag">AI agent</span> {r.agent_name || 'unnamed'}{#if r.agent_verified} · <span title="The customer approved this app from the booking's email address">signed in by the customer</span>{/if}
			{#if r.status === 'awaiting_customer'}
				· waiting for the customer to confirm from their email
			{:else if r.status === 'cancelled' && r.cancel_reason === 'declined'}
				· the customer said it wasn't them
			{:else if r.status === 'cancelled' && r.cancel_reason === 'expired'}
				· lapsed, never confirmed
			{:else if r.phone_checked_at}
				· checked by phone
			{:else if r.status === 'new'}
				· {r.agent_verified && !r.history?.some((h) => h.what.startsWith('Confirmed the assistant')) ? 'no emailed confirmation (signed in)' : 'confirmed by the customer'}; call to check
			{/if}
		</p>
	{:else if r.source === 'chat'}
		<p class="via">Booked through the site's chat</p>
	{/if}
	<p class="price-line">
		<strong>{formatUsd(r.quoted_price)}</strong> · <time datetime={r.preferred_date}>{visitDay(r.preferred_date)}</time>, {timeWindowLabels[r.preferred_window].toLowerCase()}
	</p>
	<p>
		{place(r) || 'No address given'}<br />
		{r.stories}-story · ~{r.window_count} windows · {serviceLabels[r.service_type]}
		{#if r.add_ons.length}
			<br />Add-ons: {r.add_ons.map((a) => pricing.addOns[a].label).join(', ')}
		{/if}
	</p>
	<p>
		{#if r.phone}<a href="tel:{r.phone}">{r.phone}</a> · {/if}<a href="mailto:{r.email}">{r.email}</a>
	</p>
	{#if r.notes}<p class="muted">Notes: {r.notes}</p>{/if}
	{#if r.status === 'done' && r.done_at}
		<p class="via">Marked done on the crew page by {r.done_by === 'owner' || !r.done_by ? 'the owner' : r.done_by}, {received(r.done_at)}</p>
	{/if}
	{#if r.history?.length}
		<details class="history">
			<summary>History <span class="muted">({r.history.length})</span></summary>
			<ol>
				{#each r.history as h}
					<li>
						<time datetime={h.at}>{received(h.at)}</time>
						<span><strong>{actorLabels[h.by]}</strong>{h.who ? ` (${h.who})` : ''}: {h.what}</span>
					</li>
				{/each}
			</ol>
		</details>
	{/if}
	<div class="controls">
		{@render children?.()}
		<span class="muted small">Received {received(r.created_at)}</span>
	</div>
</article>

<style>
	.request {
		margin-bottom: 12px;
	}

	.request p {
		margin: 6px 0;
	}

	/* Set apart by its dashed edge and a tint, not by fading: faded text was too faint to read. */
	.waiting {
		border-style: dashed;
		background: #f7f5ef;
		box-shadow: none;
	}

	.via {
		font-size: 0.88rem;
		color: var(--ink-soft);
	}

	.tag {
		padding: 1px 8px;
		border: 1.5px solid var(--lake);
		border-radius: 999px;
		color: var(--lake);
		font-size: 0.75rem;
		font-weight: 650;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 4px 8px;
	}

	header strong {
		overflow-wrap: anywhere;
	}

	.badge {
		font-size: 0.8rem;
		font-weight: 650;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 2px 10px;
		border-radius: 999px;
		background: var(--brand-soft);
		color: var(--brand);
	}

	.status-done {
		background: #ecfdf3;
		color: #067647;
	}

	.status-awaiting_customer {
		background: var(--glass);
		color: var(--lake);
	}

	.status-cancelled {
		background: #f2f4f7;
		color: #475467;
	}

	/* Who changed what: folded shut, so the card stays as short as before. */
	.history {
		margin: 8px 0 0;
		font-size: 0.88rem;
	}

	.history summary {
		cursor: pointer;
		color: var(--ink-soft);
		min-height: 32px;
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.history ol {
		list-style: none;
		margin: 4px 0 0;
		padding: 0 0 0 10px;
		border-left: 2px solid var(--line);
	}

	.history li {
		display: grid;
		grid-template-columns: 9.5em 1fr;
		gap: 2px 10px;
		padding: 3px 0;
	}

	.history time {
		color: var(--ink-soft);
	}

	@media (max-width: 480px) {
		.history li {
			grid-template-columns: 1fr;
		}
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 10px;
	}

	.controls :global(select) {
		min-height: 44px;
		padding: 0 10px;
		font: inherit;
		border: 1.5px solid var(--line);
		border-radius: 10px;
		background: var(--paper);
	}

	.controls :global(.btn) {
		min-height: 44px;
	}

	.small {
		font-size: 0.85rem;
	}
</style>
