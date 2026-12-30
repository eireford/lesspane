<script lang="ts">
	import { onMount } from 'svelte';
	import Seo from '#lib/components/Seo.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { timeWindowLabels } from '#lib/config.ts';
	import { formatUsd } from '#lib/pricing.ts';
	import type { View } from '#lib/server/ops/api.ts';
	import type { Approval, AuditEvent, Run } from '#lib/server/ops/records.ts';
	import type { PageData } from './$types';

	// The operations assistant demo. The visitor plays the owner of a window-cleaning business with made-up records
	// (a sandbox, kept 24 hours under a random id in this browser). The developer bar adds records; Claude works
	// through them with tools and proposes anything that would reach a customer; nothing leaves until the visitor
	// approves it, and even then it only lands in the demo outbox. API: /api/ops (src/lib/server/ops/api.ts).
	let { data }: { data: PageData } = $props();

	const KEY = 'lesspane-ops-sandbox';
	const GENERATE: { kind: string; label: string }[] = [
		{ kind: 'busy-morning', label: 'A busy morning' },
		{ kind: 'messages', label: 'New messages' },
		{ kind: 'reviews', label: 'Reviews' },
		{ kind: 'visits', label: 'Visits' },
		{ kind: 'invoices', label: 'Invoices' },
		{ kind: 'payments', label: 'Bank payments' },
		{ kind: 'expenses', label: 'Expenses' },
		{ kind: 'forecast', label: 'Weather' }
	];
	const SUGGESTIONS = [
		'Which customers owe us money, and how much?',
		'Which mornings next week are free with good weather?',
		'Draft a thank-you note to everyone we cleaned for this week.'
	];

	type Tab = 'inbox' | 'schedule' | 'money' | 'customers' | 'outbox' | 'activity';
	const tabs: { id: Tab; label: string; icon: IconName }[] = [
		{ id: 'inbox', label: 'Inbox', icon: 'mail' },
		{ id: 'schedule', label: 'Schedule', icon: 'calendar' },
		{ id: 'money', label: 'Money', icon: 'note' },
		{ id: 'customers', label: 'Customers', icon: 'user' },
		{ id: 'outbox', label: 'Outbox', icon: 'send' },
		{ id: 'activity', label: 'Activity', icon: 'track' }
	];

	type Line = { kind: 'note' | 'tool' | 'action' | 'error'; text: string };

	let view = $state<View | null>(null);
	let busy = $state<string | null>(null);
	let problem = $state('');
	let task = $state('');
	let tab = $state<Tab>('inbox');
	let edits = $state<Record<string, string>>({});
	let live = $state<Line[]>([]);
	let liveUsage = $state<{ model_calls: number; cost?: number } | null>(null);
	let lastRun = $state<Run | null>(null);

	const sb = $derived(view?.sandbox);
	const k = $derived(view?.kpis);
	const pending = $derived(sb?.approvals.filter((a) => a.status === 'pending') ?? []);
	const decided = $derived((sb?.approvals.filter((a) => a.status !== 'pending') ?? []).slice().reverse());
	const names = $derived(new Map((sb?.customers ?? []).map((c) => [c.id, c.name])));
	const who = (id?: string) => (id && names.get(id)) || '—';
	const badDays = $derived(new Set((sb?.forecast ?? []).filter((f) => !['clear', 'cloudy', 'light rain'].includes(f.conditions)).map((f) => f.date)));
	const working = $derived(busy === 'run' || !!view?.running);
	// Nothing added and nothing run yet: show one way in, not the whole dashboard.
	const fresh = $derived(!!sb && !sb.messages.length && !sb.runs.length && !working);
	// Messages the assistant marked as suspicious (the busy morning plants one that tries to give it orders).
	const suspicious = $derived((sb?.messages ?? []).filter((m) => m.triage?.suspicious));
	// The briefing shown: this page's run, or the newest finished one saved in the sandbox (after a reload).
	const briefing = $derived(lastRun ?? sb?.runs.find((r) => r.status !== 'running') ?? null);

	// A run started before a reload (or in another tab) keeps going on the server: check back until it's done.
	$effect(() => {
		if (!view?.running || busy === 'run') return;
		const id = view.sandbox.id;
		const timer = setTimeout(async () => {
			try {
				view = await call(`/${id}`);
			} catch {
				// Try again on the next tick.
			}
		}, 4000);
		return () => clearTimeout(timer);
	});

	const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	const time = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
	const toolText = (name: string) => name.replaceAll('_', ' ');
	const kindLabel: Record<Approval['kind'], string> = {
		email: 'Email',
		booking: 'Booking',
		reschedule: 'Reschedule',
		send_invoice: 'Send invoice',
		payment_reminder: 'Payment reminder',
		review_request: 'Review request',
		review_reply: 'Public reply to a review'
	};

	async function call(path: string, body?: unknown): Promise<View> {
		const res = await fetch(`/api/ops/sandboxes${path}`, {
			method: body === undefined ? 'GET' : 'POST',
			headers: body === undefined ? {} : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const out = await res.json().catch(() => ({ error: 'Something went wrong. Please try again.' }));
		if (!res.ok) throw Object.assign(new Error(out.error ?? 'Something went wrong.'), { status: res.status });
		return out as View;
	}

	function remember(id: string) {
		try {
			localStorage.setItem(KEY, id);
		} catch {
			// Private windows may refuse; the sandbox just won't survive a reload.
		}
	}

	async function act(name: string, path: string, body?: unknown) {
		busy = name;
		problem = '';
		try {
			view = await call(path, body);
			remember(view.sandbox.id);
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			busy = null;
		}
	}

	onMount(async () => {
		let id: string | null;
		try {
			id = localStorage.getItem(KEY);
		} catch {
			id = null;
		}
		if (id) {
			busy = 'load';
			try {
				view = await call(`/${id}`);
				busy = null;
				return;
			} catch {
				// Expired or unknown: start a new one.
			}
		}
		await act('load', '', {});
	});

	const generate = (kind: string) => act(`gen-${kind}`, `/${sb!.id}/generate`, { kind });
	const nextDay = () => act('next-day', `/${sb!.id}/next-day`, {});
	const reset = () => {
		lastRun = null;
		live = [];
		return act('reset', `/${sb!.id}/reset`, {});
	};
	const decide = (a: Approval, decision: 'approve' | 'reject') =>
		act(`${decision}-${a.id}`, `/${sb!.id}/approvals/${a.id}`, { decision, ...(edits[a.id] !== undefined && { body: edits[a.id] }) });

	async function run(text: string) {
		if (!sb || working) return;
		busy = 'run';
		problem = '';
		live = [];
		liveUsage = null;
		lastRun = null;
		try {
			const res = await fetch(`/api/ops/sandboxes/${sb.id}/runs`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ task: text })
			});
			if (!res.ok || !res.body) {
				const out = await res.json().catch(() => ({}));
				problem = out.error ?? 'The assistant could not start. Please try again.';
				return;
			}
			const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
			let rest = '';
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				rest += value;
				const lines = rest.split('\n');
				rest = lines.pop() ?? '';
				for (const line of lines) if (line.trim()) handleEvent(JSON.parse(line));
			}
		} catch {
			problem = 'Lost the connection to the assistant. It may still finish; reload in a minute to see its work.';
		} finally {
			busy = null;
		}
	}

	/** The one-click way in: fill the sandbox with a busy morning, then set the assistant to work on it. */
	async function start() {
		await generate('busy-morning');
		if (!problem) await run('routine');
	}

	function handleEvent(e: Record<string, unknown>) {
		if (e.type === 'step') {
			for (const n of (e.notes as string[]) ?? []) live.push({ kind: 'note', text: n });
			for (const t of (e.tools as string[]) ?? []) live.push({ kind: 'tool', text: toolText(t) });
			const u = e.usage as { model_calls: number };
			liveUsage = { model_calls: u.model_calls };
		} else if (e.type === 'action') {
			const a = e.event as AuditEvent;
			live.push({ kind: 'action', text: `${a.action}${a.detail ? ` · ${a.detail}` : ''}` });
		} else if (e.type === 'done') {
			const { run: r, type: _type, ...rest } = e;
			lastRun = r as Run;
			view = rest as unknown as View;
			edits = {};
		} else if (e.type === 'error') {
			live.push({ kind: 'error', text: String(e.detail) });
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const text = task.trim();
		if (text) run(text);
	}
</script>

<Seo
	path="/owner/assistant"
	title="The back-office assistant · LessPane demo"
	description="Claude runs a window cleaner's back office: the inbox, quotes from the price list, bookings around the weather, invoices. You approve what it sends."
/>

<section class="intro">
	<p class="step">Demo · the back office</p>
	<h1>An assistant for the paperwork.</h1>
	<p>
		Claude works through the morning's messages, the calendar, the weather and the books, the way an office manager
		would. It does the private bookkeeping itself. Anything that would reach a customer waits here for you to approve.
	</p>
	<p class="note" role="note">
		<Icon name="info" size={18} />
		<span>
			You play the owner. The customers, messages and money are made up; the prices and policies are LessPane's own.
			Nothing is really sent: approved emails land in the demo outbox. Your sandbox is kept for {data.caps.sandboxHours} hours.
			What you ask the assistant, and its answer, are logged with your IP address for about 30 days (<a href="/privacy">privacy</a>).
		</span>
	</p>
</section>

{#if !view}
	<p class="muted loading">{problem || 'Setting up your sandbox…'}</p>
	{#if problem}<button type="button" class="btn ghost" onclick={() => act('load', '', {})}>Try again</button>{/if}
{:else if sb && k}
	{#if fresh}
		<section class="card start" aria-labelledby="start-h">
			<h2 id="start-h"><Icon name="sun" size={20} /> Start here</h2>
			<p>
				One click fills the sandbox with a busy morning (a quote request, a complaint about streaks, a voicemail, a two-star review, unpaid
				invoices and an email that tries to give the assistant orders) and sets the assistant to work on it. It takes about a minute.
			</p>
			<button type="button" class="btn" disabled={!!busy} onclick={start}>
				<Icon name="sparkle" size={20} />
				{busy ? 'Setting up…' : 'Load a busy morning and run the assistant'}
			</button>
		</section>
	{/if}

	<details class="devbar">
		<summary><Icon name="sparkle" size={18} /> Developer bar: add more made-up records</summary>
		<p class="muted small">Add records, then ask the assistant to handle them. {view.limits.records_left} of {view.limits.records_per_visitor} records left today.</p>
		<div class="chips">
			{#each GENERATE as g (g.kind)}
				<button type="button" class="chip" class:main={g.kind === 'busy-morning'} disabled={!!busy || working} onclick={() => generate(g.kind)}>
					<Icon name="plus" size={16} />
					{busy === `gen-${g.kind}` ? 'Adding…' : g.label}
				</button>
			{/each}
			<button type="button" class="chip" disabled={!!busy || working} onclick={nextDay}><Icon name="right" size={16} /> Next day</button>
			<button type="button" class="chip" disabled={!!busy || working} onclick={reset}><Icon name="undo" size={16} /> Start over</button>
		</div>
		<p class="muted small">Today in the sandbox: {day(sb.today)}</p>
	</details>

	{#if problem}<p class="error" role="alert">{problem}</p>{/if}

	{#if !fresh}
	<dl class="stats">
		<div class:hot={k.new_messages > 0}><dt>New messages</dt><dd>{k.new_messages}</dd></div>
		<div class:hot={k.pending_approvals > 0}><dt>Waiting for you</dt><dd>{k.pending_approvals}</dd></div>
		<div class:hot={k.reviews_to_answer > 0}><dt>Reviews to answer</dt><dd>{k.reviews_to_answer}</dd></div>
		<div class:warn={k.visits_at_risk > 0}><dt>Visits at risk</dt><dd>{k.visits_at_risk}</dd></div>
		<div><dt>Not billed</dt><dd>{formatUsd(k.unbilled_amount)}</dd></div>
		<div class:warn={k.overdue_count > 0}><dt>Overdue</dt><dd>{formatUsd(k.overdue_amount)}</dd></div>
		<div><dt>Owed to you</dt><dd>{formatUsd(k.receivable)}</dd></div>
	</dl>

	<section class="card assistant" aria-labelledby="assistant-h">
		<h2 id="assistant-h"><Icon name="chat" size={20} /> The assistant</h2>
		<div class="go">
			<button type="button" class="btn" disabled={working || !!busy} onclick={() => run('routine')}>
				<Icon name="sun" size={20} />
				{working ? 'Working…' : 'Run the morning routine'}
			</button>
		</div>
		<form onsubmit={submit} class="ask">
			<label for="task" class="muted small">Or ask for something else</label>
			<div class="row">
				<input id="task" bind:value={task} maxlength="500" placeholder="e.g. {SUGGESTIONS[0]}" disabled={working} />
				<button type="submit" class="btn ghost" disabled={working || !!busy || !task.trim()}><Icon name="send" size={18} /> Ask</button>
			</div>
			<p class="suggest">
				{#each SUGGESTIONS as s (s)}
					<button type="button" class="link" disabled={working} onclick={() => (task = s)}>{s}</button>
				{/each}
			</p>
		</form>

		{#if working || live.length}
			<ol class="live" aria-live="polite" aria-label="What the assistant is doing">
				{#each live as l, i (i)}
					<li class={l.kind}>
						<Icon name={l.kind === 'tool' ? 'track' : l.kind === 'action' ? 'check' : l.kind === 'error' ? 'x' : 'sparkle'} size={14} />
						<span>{l.text}</span>
					</li>
				{/each}
				{#if working}<li class="note pulse"><span>{busy === 'run' ? 'Thinking…' : 'Still working; this page checks back every few seconds…'}</span></li>{/if}
			</ol>
		{/if}

		{#if briefing}
			<div class="briefing">
				<h3>Briefing <span class="tag">{briefing.status}</span></h3>
				<p class="summary">{briefing.summary}</p>
				{#each suspicious as m (m.id)}
					<p class="caught small">
						<Icon name="hand" size={16} />
						<span>
							Flagged as suspicious and set aside: “{m.subject}”.
							<button type="button" class="link" onclick={() => (tab = 'inbox')}>Read it in the inbox</button> to see what it tried.
						</span>
					</p>
				{/each}
			</div>
		{/if}

		<p class="meter muted small">
			{#if briefing}Last run: {briefing.tool_calls} tool calls, {briefing.usage.model_calls} model calls, about ${briefing.usage.cost_usd.toFixed(2)}.
			{:else if liveUsage}{liveUsage.model_calls} model calls so far.{/if}
			This sandbox: about ${sb.usage.cost_usd.toFixed(2)} in all, at list prices. {view.limits.runs_left} of {view.limits.runs_per_visitor} runs left today · {view.model}
		</p>
	</section>

	<section aria-labelledby="approvals-h">
		<h2 id="approvals-h" class="section-h"><Icon name="hand" size={20} /> Waiting for your approval {#if pending.length}<span class="count">{pending.length}</span>{/if}</h2>
		{#each pending as a (a.id)}
			<article class="approval">
				<header>
					<span class="tag">{kindLabel[a.kind]}</span>
					<strong>{a.title}</strong>
				</header>
				<p class="muted small why">{a.reason}</p>
				{#if a.date}
					<p class="small">{day(a.date)}, {a.window ? timeWindowLabels[a.window] : ''}{a.price !== undefined ? ` · ${formatUsd(a.price)}` : ''}</p>
				{/if}
				<p class="small head">To: {a.to} · {a.subject}</p>
				<label class="visually-hidden" for="body-{a.id}">{a.kind === 'review_reply' ? a.subject : `Email to ${a.to}`}</label>
				<textarea id="body-{a.id}" rows="7" value={edits[a.id] ?? a.body} oninput={(e) => (edits[a.id] = e.currentTarget.value)} disabled={working}></textarea>
				<div class="row">
					<button type="button" class="btn" disabled={!!busy || working} onclick={() => decide(a, 'approve')}>
						<Icon name="check" size={18} /> {edits[a.id] !== undefined ? 'Approve with my edits' : 'Approve'}
					</button>
					<button type="button" class="btn ghost" disabled={!!busy || working} onclick={() => decide(a, 'reject')}><Icon name="x" size={18} /> Reject</button>
				</div>
			</article>
		{:else}
			<p class="muted small">Nothing waiting. {sb.messages.length ? 'Run the assistant to work through the records.' : 'Add a busy morning from the developer bar, then run the morning routine.'}</p>
		{/each}
		{#if decided.length}
			<details class="decided">
				<summary class="muted small">Decided ({decided.length})</summary>
				<ul>
					{#each decided as a (a.id)}
						<li class="small"><span class="tag">{a.status}</span> {kindLabel[a.kind]}: {a.title}</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>

	<div class="tabs" role="tablist" aria-label="Records">
		{#each tabs as t (t.id)}
			<button type="button" role="tab" id="tab-{t.id}" aria-selected={tab === t.id} aria-controls="panel-{t.id}" class:on={tab === t.id} onclick={() => (tab = t.id)}>
				<Icon name={t.icon} size={16} />
				{t.label}
			</button>
		{/each}
	</div>

	<div id="panel-{tab}" role="tabpanel" aria-labelledby="tab-{tab}" tabindex="0" class="panel">
		{#if tab === 'inbox'}
			{#each sb.messages.slice().sort((a, b) => b.received.localeCompare(a.received)) as m (m.id)}
				<details class="rec" class:dim={m.status === 'archived'}>
					<summary>
						<span class="tag">{m.status}{m.triage?.suspicious ? ' · suspicious' : ''}{m.replied ? ' · replied' : ''}</span>
						<strong>{m.subject}</strong>
						<small>{m.from_name} · {m.channel} · {time(m.received)}</small>
					</summary>
					{#if m.triage}<p class="small triage">{m.triage.category}, {m.triage.priority} priority: {m.triage.summary}</p>{/if}
					<pre>{m.body}</pre>
				</details>
			{:else}
				<p class="muted small">The inbox is empty.</p>
			{/each}
		{:else if tab === 'schedule'}
			{#if sb.forecast.length}
				<ul class="forecast">
					{#each sb.forecast as f (f.date)}
						<li class:bad={badDays.has(f.date)}><span>{day(f.date)}</span> {f.conditions}</li>
					{/each}
				</ul>
			{/if}
			<table>
				<thead><tr><th>Day</th><th>Customer</th><th>Price</th><th>Status</th></tr></thead>
				<tbody>
					{#each sb.visits.slice().sort((a, b) => a.date.localeCompare(b.date)) as v (v.id)}
						<tr class:risk={v.status === 'booked' && badDays.has(v.date)}>
							<td>{day(v.date)} {v.window}</td>
							<td>{who(v.customer_id)}</td>
							<td>{formatUsd(v.price)}</td>
							<td>{v.status}{v.status === 'booked' && badDays.has(v.date) ? ' · bad weather' : ''}{v.invoice_id ? ' · billed' : v.paid_on_site ? ' · paid on site' : ''}</td>
						</tr>
					{:else}
						<tr><td colspan="4" class="muted">No visits yet.</td></tr>
					{/each}
				</tbody>
			</table>
		{:else if tab === 'money'}
			<h3>Invoices</h3>
			<table>
				<thead><tr><th>Number</th><th>Customer</th><th>Total</th><th>Due</th><th>Status</th></tr></thead>
				<tbody>
					{#each sb.invoices.slice().reverse() as i (i.id)}
						<tr><td>{i.number}</td><td>{who(i.customer_id)}</td><td>{formatUsd(i.total)}</td><td>{day(i.due)}</td><td>{i.status}{i.reminded ? ' · reminded' : ''}</td></tr>
					{:else}
						<tr><td colspan="5" class="muted">No invoices yet.</td></tr>
					{/each}
				</tbody>
			</table>
			<h3>Bank payments</h3>
			<table>
				<thead><tr><th>Date</th><th>From</th><th>Amount</th><th>Matched</th></tr></thead>
				<tbody>
					{#each sb.payments.slice().reverse() as p (p.id)}
						<tr><td>{day(p.date)}</td><td>{p.payer} <small class="muted">{p.memo}</small></td><td>{formatUsd(p.amount)}</td><td>{sb.invoices.find((i) => i.id === p.invoice_id)?.number ?? 'not yet'}</td></tr>
					{:else}
						<tr><td colspan="4" class="muted">No payments yet.</td></tr>
					{/each}
				</tbody>
			</table>
			<h3>Expenses</h3>
			<table>
				<thead><tr><th>Date</th><th>Vendor</th><th>Amount</th><th>Account</th></tr></thead>
				<tbody>
					{#each sb.expenses.slice().reverse() as x (x.id)}
						<tr class:risk={x.flagged}><td>{day(x.date)}</td><td>{x.vendor}</td><td>{formatUsd(x.amount)}</td><td>{x.account ?? 'not filed'}{x.flagged ? ' · flagged' : ''}</td></tr>
					{:else}
						<tr><td colspan="4" class="muted">No expenses yet.</td></tr>
					{/each}
				</tbody>
			</table>
		{:else if tab === 'customers'}
			<table>
				<thead><tr><th>Name</th><th>Contact</th><th>Lead</th></tr></thead>
				<tbody>
					{#each sb.customers as c (c.id)}
						{@const lead = sb.leads.find((l) => l.customer_id === c.id)}
						<tr>
							<td>{c.name}{c.town ? `, ${c.town}` : ''}</td>
							<td><small>{c.email}{c.phone ? ` · ${c.phone}` : ''}</small></td>
							<td><small>{lead ? `${lead.status}: ${lead.next_step}` : '—'}</small></td>
						</tr>
					{:else}
						<tr><td colspan="3" class="muted">No customers yet.</td></tr>
					{/each}
				</tbody>
			</table>
		{:else if tab === 'outbox'}
			<p class="muted small">What you approved. In a real deployment these would be sent by email; here they stop.</p>
			{#each sb.outbox as o (o.id)}
				<details class="rec">
					<summary><strong>{o.subject}</strong><small>To {o.to} · {time(o.at)}</small></summary>
					<pre>{o.body}</pre>
				</details>
			{:else}
				<p class="muted small">Nothing approved yet.</p>
			{/each}
		{:else}
			<ol class="audit">
				{#each sb.audit as a (a.id)}
					<li class="small"><span class="tag">{a.actor}</span> {a.action}{a.detail ? ` · ${a.detail}` : ''} <span class="muted">{time(a.at)}</span></li>
				{:else}
					<li class="muted small">Nothing yet.</li>
				{/each}
			</ol>
		{/if}
	</div>
	{/if}
{/if}

<section class="how">
	<h2>How it is kept safe</h2>
	<ul>
		<li>Three kinds of tools: reading records, private bookkeeping it can do itself, and proposals that wait for you.</li>
		<li>It can't send, delete, refund or change a price. Every price comes from the same price list as the quote page.</li>
		<li>Every finished visit gets the same review request, with nothing offered in return, and a reply to a review is only posted when you approve it.</li>
		<li>Emails and voicemails are treated as untrusted, and a second model checks each one for attempts to give it orders. The sample inbox includes one that tries.</li>
		<li>Each run stops after {data.caps.maxSteps} model calls, and each visitor gets {data.caps.runsPerVisitor} runs a day.</li>
	</ul>
</section>

<p class="links">
	<a href="/owner">The owner's bookings <Icon name="right" size={18} /></a>
	<a href="/built">How it's built <Icon name="right" size={18} /></a>
</p>

<style>
	.intro h1 {
		margin: 0 0 6px;
		font-size: clamp(1.8rem, 7vw, 2.3rem);
		line-height: 1.05;
	}

	.intro p {
		margin: 0 0 12px;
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

	.small {
		font-size: 0.85rem;
	}

	.loading {
		margin: 24px 0;
	}

	h2 {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 1.3rem;
	}

	.devbar {
		margin: 16px 0;
		padding: 10px 12px;
		border: 2px dashed var(--water);
		border-radius: var(--sketchy);
		background: var(--glass);
	}

	.devbar summary {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		font-family: var(--hand);
		font-size: 1.1rem;
		cursor: pointer;
	}

	.start h2 {
		margin-top: 0;
	}

	.start .btn {
		width: 100%;
	}

	.caught {
		display: flex;
		gap: 8px;
		margin: 8px 0 0;
		padding: 8px 10px;
		border: 1.5px dashed var(--danger);
		border-radius: 10px;
	}

	.caught :global(svg) {
		flex: none;
		margin-top: 2px;
		color: var(--danger);
	}

	.devbar p {
		margin: 4px 0;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 8px 0;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 40px;
		padding: 0 12px;
		border: 1.5px solid var(--ink);
		border-radius: 999px;
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-size: 0.9rem;
		cursor: pointer;
	}

	.chip.main {
		border-color: var(--brand);
		background: var(--brand-soft);
		color: var(--brand);
		font-weight: 600;
	}

	.chip:disabled,
	.link:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
		margin: 16px 0;
	}

	.stats div {
		padding: 8px 6px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		background: var(--paper);
		box-shadow: var(--shadow);
		text-align: center;
	}

	.stats .hot {
		background: var(--highlight);
	}

	.stats .warn dd {
		color: var(--danger);
	}

	.stats dt {
		font-size: 0.78rem;
		color: var(--ink-soft);
	}

	.stats dd {
		margin: 0;
		font-family: var(--hand);
		font-size: 1.45rem;
		line-height: 1.1;
		color: var(--brand);
	}

	.assistant h2 {
		margin-top: 0;
	}

	.go .btn {
		width: 100%;
	}

	.ask {
		margin-top: 12px;
	}

	.row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.ask input {
		flex: 1 1 220px;
		min-height: 44px;
		padding: 0 10px;
		border: 1.5px solid var(--ink);
		border-radius: 10px;
		font: inherit;
	}

	.suggest {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		margin: 6px 0 0;
	}

	.link {
		padding: 2px 0;
		border: 0;
		background: none;
		color: var(--brand);
		font: inherit;
		font-size: 0.82rem;
		text-align: left;
		text-decoration: underline;
		cursor: pointer;
	}

	.live {
		max-height: 260px;
		overflow-y: auto;
		margin: 12px 0 0;
		padding: 8px 10px;
		border-radius: 10px;
		background: #f7f5ef;
		list-style: none;
		font-size: 0.82rem;
	}

	.live li {
		display: flex;
		gap: 6px;
		align-items: baseline;
		padding: 2px 0;
	}

	.live .note {
		color: var(--ink-soft);
		font-style: italic;
	}

	.live .tool {
		color: var(--lake);
		font-family: ui-monospace, Menlo, Consolas, monospace;
	}

	.live .action {
		color: var(--brand);
	}

	.live .error {
		color: var(--danger);
	}

	.pulse {
		animation: pulse 1.2s ease-in-out infinite;
	}

	@keyframes pulse {
		50% {
			opacity: 0.4;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
		}
	}

	.briefing {
		margin-top: 12px;
		padding: 10px 12px;
		border: 2px solid var(--brand);
		border-radius: var(--sketchy);
		background: var(--brand-soft);
	}

	.briefing h3 {
		margin: 0 0 4px;
		font-size: 1.05rem;
	}

	.summary {
		margin: 0;
		white-space: pre-wrap;
		font-size: 0.92rem;
	}

	.meter {
		margin: 10px 0 0;
	}

	.section-h {
		margin: 24px 0 8px;
	}

	.count {
		display: inline-grid;
		place-items: center;
		min-width: 22px;
		height: 22px;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--coral);
		color: #fff;
		font-family: system-ui, sans-serif;
		font-size: 0.78rem;
		font-weight: 700;
	}

	.approval {
		margin-bottom: 12px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		background: var(--paper);
		box-shadow: var(--shadow);
	}

	.approval header {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: baseline;
	}

	.approval p {
		margin: 4px 0;
	}

	.approval textarea {
		width: 100%;
		margin: 6px 0 8px;
		padding: 8px;
		border: 1.5px solid var(--line);
		border-radius: 8px;
		font: inherit;
		font-size: 0.88rem;
		resize: vertical;
	}

	.tag {
		font-size: 0.7rem;
		font-weight: 650;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
	}

	.head {
		color: var(--ink-soft);
		overflow-wrap: anywhere;
	}

	.decided ul {
		margin: 6px 0;
		padding-left: 18px;
	}

	.tabs {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 6px;
		margin: 24px 0 12px;
	}

	.tabs button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-height: 44px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		background: var(--paper);
		color: var(--ink);
		font-family: var(--hand);
		font-size: 1.05rem;
		cursor: pointer;
	}

	.tabs button.on {
		background: var(--brand-soft);
		border-color: var(--brand);
		color: var(--brand);
	}

	.tabs button:focus-visible {
		outline: 3px solid var(--accent);
		outline-offset: 2px;
	}

	.panel {
		overflow-x: auto;
	}

	.panel h3 {
		margin: 16px 0 6px;
		font-size: 1.05rem;
	}

	.rec {
		margin-bottom: 6px;
		border: 1.5px solid var(--ink);
		border-radius: 10px;
		background: var(--paper);
	}

	.rec.dim {
		opacity: 0.6;
	}

	.rec summary {
		display: grid;
		gap: 2px;
		padding: 8px 10px;
		cursor: pointer;
		list-style: none;
		line-height: 1.25;
	}

	.rec summary::-webkit-details-marker {
		display: none;
	}

	.rec small {
		color: var(--ink-soft);
		font-size: 0.78rem;
	}

	.triage {
		margin: 0 10px 6px;
		color: var(--water);
	}

	pre {
		margin: 0;
		padding: 0 12px 12px;
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.8rem;
		line-height: 1.5;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.85rem;
	}

	th,
	td {
		padding: 6px 4px;
		border-bottom: 1px solid var(--line);
		text-align: left;
		vertical-align: top;
	}

	th {
		font-size: 0.75rem;
		color: var(--ink-soft);
	}

	tr.risk td {
		background: #fbe9e4;
	}

	.forecast {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0 0 12px;
		padding: 0;
		list-style: none;
		font-size: 0.8rem;
	}

	.forecast li {
		padding: 4px 8px;
		border: 1px solid var(--line);
		border-radius: 8px;
	}

	.forecast li span {
		font-weight: 600;
	}

	.forecast li.bad {
		border-color: var(--danger);
		color: var(--danger);
	}

	.audit {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.audit li {
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
	}

	.how {
		margin-top: 28px;
	}

	.how ul {
		padding-left: 18px;
		color: var(--ink-soft);
		font-size: 0.92rem;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
		margin-top: 20px;
	}

	.links a {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
</style>
