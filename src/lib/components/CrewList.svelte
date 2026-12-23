<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { pricing, serviceLabels, timeWindowLabels } from '#lib/config.ts';
	import { formatUsd } from '#lib/pricing.ts';
	import type { CrewVisit } from '#lib/server/admin-access.ts';

	// The crew's list of visits for today and tomorrow, used by the real page (/crew, a form per visit) and the
	// demo (/owner/crew, where "done" only changes this page). It gets CrewVisit and nothing more: no email, booking source
	// or private link ever reaches this component.
	let { visits, today, onDone }: { visits: CrewVisit[]; today: string; onDone?: (id: string) => void } = $props();

	const days = $derived(
		[...new Set(visits.map((v) => v.preferred_date))].map((date) => ({ date, visits: visits.filter((v) => v.preferred_date === date) }))
	);
	const longDate = (iso: string) =>
		new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
	const dayName = (iso: string) => (iso === today ? `Today, ${longDate(iso)}` : iso > today ? `Tomorrow, ${longDate(iso)}` : longDate(iso));
	const summary = (list: CrewVisit[]) => {
		const done = list.filter((v) => v.status === 'done').length;
		return `${list.length} ${list.length === 1 ? 'visit' : 'visits'}${done ? `, ${done} done` : ''}`;
	};
	const place = (v: CrewVisit) => [v.address, v.zip].filter(Boolean).join(' ');
	const mapUrl = (v: CrewVisit) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place(v))}`;
</script>

{#each days as d (d.date)}
	<section class="day" aria-labelledby="day-{d.date}">
		<h2 id="day-{d.date}">{dayName(d.date)}</h2>
		<p class="count">{d.date < today ? 'Not marked done. If the job was finished, mark it now.' : summary(d.visits)}</p>
		{#each d.visits as v (v.id)}
			<article class="visit" class:done={v.status === 'done'} class:late={v.preferred_date < today}>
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
				{#if v.name || v.phone}
					<p class="who">
						<Icon name="user" size={18} />
						<span>{v.name || 'No name given'}{#if v.phone}{' · '}<a href="tel:{v.phone}">{v.phone}</a>{/if}</span>
					</p>
				{/if}
				<p class="job">
					{v.stories} {v.stories === 1 ? 'floor' : 'floors'} · about {v.window_count} windows · {serviceLabels[v.service_type]}
				</p>
				{#if v.add_ons.length}
					<p class="extras">Extras: {v.add_ons.map((k) => pricing.addOns[k].label).join(', ')}</p>
				{/if}
				<p class="collect">To collect when the job is done: <strong>{formatUsd(v.quoted_price)}</strong></p>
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

	.count {
		margin: 0 0 10px;
		font-size: 0.9rem;
		color: var(--ink-soft);
	}

	h2 {
		margin: 0 0 2px;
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

	.visit.late {
		border-color: var(--danger);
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
	.who,
	.notes {
		display: flex;
		gap: 6px;
	}

	.where {
		font-size: 1.1rem;
	}

	.where :global(svg),
	.who :global(svg),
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
