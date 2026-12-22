<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { pricing, serviceLabels, timeWindowLabels } from '#lib/config.ts';
	import type { CrewVisit } from '#lib/server/admin-access.ts';

	// The crew's list of visits for today and tomorrow, used by the real page (/crew, a form per visit) and the
	// demo (/owner/crew, where "done" only changes this page). It gets CrewVisit and nothing more: no price, phone
	// or email ever reaches this component.
	let { visits, today, onDone }: { visits: CrewVisit[]; today: string; onDone?: (id: string) => void } = $props();

	const days = $derived(
		[...new Set(visits.map((v) => v.preferred_date))].map((date) => ({ date, visits: visits.filter((v) => v.preferred_date === date) }))
	);
	const dayName = (iso: string) =>
		`${iso === today ? 'Today' : 'Tomorrow'}, ${new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })}`;
	const place = (v: CrewVisit) => [v.address, v.zip].filter(Boolean).join(' ');
	const mapUrl = (v: CrewVisit) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place(v))}`;
</script>

{#each days as d (d.date)}
	<section class="day" aria-labelledby="day-{d.date}">
		<h2 id="day-{d.date}">{dayName(d.date)}</h2>
		{#each d.visits as v (v.id)}
			<article class="visit" class:done={v.status === 'done'}>
				<header>
					<strong>{timeWindowLabels[v.preferred_window]}</strong>
					{#if v.status === 'done'}<span class="tag"><Icon name="check" size={14} /> Done</span>{/if}
				</header>
				<p class="where">
					<Icon name="pin" size={18} />
					{#if v.address}
						<a href={mapUrl(v)} rel="noreferrer" target="_blank">{place(v)}</a>
					{:else}
						<span>No street address given (ZIP {v.zip}). Ask the owner.</span>
					{/if}
				</p>
				<p class="job">
					{v.first_name ? `${v.first_name} · ` : ''}{v.stories} {v.stories === 1 ? 'floor' : 'floors'} · about {v.window_count} windows · {serviceLabels[v.service_type]}
				</p>
				{#if v.add_ons.length}
					<p class="extras">Extras: {v.add_ons.map((k) => pricing.addOns[k].label).join(', ')}</p>
				{/if}
				{#if v.notes}<p class="notes"><Icon name="note" size={16} /> <span>{v.notes}</span></p>{/if}
				{#if v.status === 'confirmed' && v.preferred_date <= today}
					{#if onDone}
						<button type="button" class="btn" onclick={() => onDone(v.id)}><Icon name="check" size={18} /> Mark done</button>
					{:else}
						<form method="POST" action="?/done" use:enhance>
							<input type="hidden" name="id" value={v.id} />
							<button type="submit" class="btn"><Icon name="check" size={18} /> Mark done</button>
						</form>
					{/if}
				{/if}
			</article>
		{/each}
	</section>
{:else}
	<p class="muted">No confirmed visits today or tomorrow.</p>
{/each}

<style>
	.day {
		margin: 0 0 24px;
	}

	h2 {
		margin: 0 0 10px;
		font-family: var(--hand);
		font-weight: 400;
		font-size: 1.5rem;
	}

	.visit {
		display: grid;
		gap: 6px;
		margin: 0 0 12px;
		padding: 14px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		background: var(--paper);
		box-shadow: var(--shadow);
	}

	.visit.done {
		border-style: dashed;
		background: var(--brand-soft);
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	p {
		margin: 0;
	}

	.where,
	.notes {
		display: flex;
		gap: 6px;
	}

	.where {
		font-size: 1.1rem;
	}

	.where :global(svg),
	.notes :global(svg) {
		flex: none;
		margin-top: 3px;
		color: var(--brand);
	}

	.job,
	.extras {
		color: var(--ink-soft);
	}

	.notes {
		padding: 8px 10px;
		border: 1.5px dashed var(--accent);
		border-radius: 10px;
	}

	.tag {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--brand);
	}

	.btn {
		width: 100%;
		margin-top: 4px;
	}
</style>
