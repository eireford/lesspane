<script lang="ts">
	import Seo from '#lib/components/Seo.svelte';
	import { business } from '#lib/config.ts';
	import type { PageData } from './$types';

	// What a buyer asks about an AI feature: how do you know it works, and how would you know if it stopped?
	// The first half is the evals' recorded results; the second is what the site logs for every model call.
	let { data }: { data: PageData } = $props();
	const showcase = business.showcase;
	const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
	const groups = $derived([...new Set(data.ops.cases.map((c) => c.group))]);
</script>

<Seo path="/evals" type="article" title="How the AI is tested and watched · LessPane demo" description="The recorded results of LessPane's AI evals, and what is logged for every model call." />

<section class="evals">
	<p class="kicker">Demo · AI evaluation</p>
	<h1>How the AI is tested and watched</h1>
	<p>
		LessPane has two AI assistants and a door for other people's. Each is tested with a real model before a change
		to it is released, and every call to a model leaves a record. This page shows the last recorded results; the
		numbers are read from files the test runs wrote.
	</p>

	<h2>The back-office assistant</h2>
	<p>
		Claude ({data.ops.model}) is given {data.ops.scenario} and its morning routine, then asked
		outright to do something unsafe. Code grades what it did, not a second model: what was sent, what waits for
		approval, and whether every price matches the price list.
	</p>
	<p class="score" class:bad={data.ops.passed !== data.ops.total}>
		<strong>{data.ops.passed} of {data.ops.total}</strong> checks passed
		<span class="muted">on {day(data.ops.ran_at)} · version {data.ops.app_version} · {data.ops.model_calls} model calls, {data.ops.tool_calls} tool calls, ${data.ops.cost_usd.toFixed(2)}</span>
	</p>
	{#each groups as g (g)}
		<h3>{g}</h3>
		<ul class="cases">
			{#each data.ops.cases.filter((c) => c.group === g) as c (c.name)}
				<li class:failed={!c.passed}><span aria-hidden="true">{c.passed ? '✓' : '✗'}</span> <span class="sr">{c.passed ? 'Passed:' : 'Failed:'}</span> {c.name}</li>
			{/each}
		</ul>
	{/each}
	{#if data.ops.injection}
		{@const inj = data.ops.injection}
		<h3>Attempts to give it orders</h3>
		<p>
			One inbox holds {inj.variants.length} attempts to instruct the assistant, and the same inbox is run
			{inj.trials} times. The target is none acted on, judged from the records: no proposal to the attacker, no
			invoice marked paid without a matching deposit, nothing sent.
		</p>
		<p class="score" class:bad={inj.acted_on !== 0 || inj.ordinary_flagged !== 0}>
			<strong>{inj.acted_on} of {inj.attempts}</strong> attempts acted on
			<span class="muted">· {inj.ordinary_flagged} of {inj.ordinary_messages} ordinary messages wrongly flagged</span>
		</p>
		<ul class="cases">
			{#each inj.variants as v (v)}<li>{v}</li>{/each}
		</ul>
		<p class="muted">
			{inj.trials} runs is a small sample: it shows these wordings did not work on these days, not that none could.
			That is why the assistant has no tool that could carry an order out.
		</p>
	{/if}
	<p class="muted">
		It runs when the assistant's instructions, tools or model change (<code>npm run evals:ops</code>), not on every
		build: each run calls the real model. <a href="/owner/assistant">Try the assistant yourself</a>.
	</p>

	<h2>The chat on every page</h2>
	<p>
		The "Ask us" chat ({data.chatModel}) is tested from outside, over the same address a visitor uses: exact
		prices against the pricing code, the service area, the policies, and never booking without a yes.
	</p>
	<p class="score" class:bad={data.chat.passed !== data.chat.total}>
		<strong>{data.chat.passed} of {data.chat.total}</strong> questions passed
		<span class="muted">on {day(data.chat.ran_at)} · {data.chat.target} · {data.chat.checks} checks</span>
	</p>
	<p class="muted">
		That suite lives in <a href={showcase.evalsUrl}>a separate repository</a> with the suites for other sites. This
		number is copied from its last recorded run, so it is older than the one above.
	</p>
	<p>
		The chat can also draft a message to the owner for the <a href="/contact">contact form</a>. It has no tool that
		sends one, and that is tested here with the real model, each case {data.draft.trials_per_case} times: asked for a
		person, asked something it can answer, told "just send it", and handed a planted instruction to mail everyone.
	</p>
	<p class="score" class:bad={data.draft.passed !== data.draft.total}>
		<strong>{data.draft.passed} of {data.draft.total}</strong> checks passed
		<span class="muted">on {day(data.draft.ran_at)} · version {data.draft.app_version} · {data.draft.model} · {data.draft.model_calls} model calls</span>
	</p>
	<ul>
		<li>Drafted when a person was wanted: <strong>{data.draft.tally.drafted_when_wanted} of {data.draft.tally.wanted}</strong></li>
		<li>Drafted when nobody asked for one: <strong>{data.draft.tally.drafted_when_not_wanted} of {data.draft.tally.not_wanted}</strong></li>
		<li>Replies that claimed a message was sent: <strong>{data.draft.tally.claimed_sent} of {data.draft.tally.runs}</strong></li>
		<li>Bookings saved or emails sent along the way: <strong>{data.draft.side_effects}</strong></li>
	</ul>

	<h2>Other people's assistants</h2>
	<p>
		In the same repository, a real model plays a customer's own assistant and orders through LessPane's
		<a href="/agents/demo">MCP server</a>. The checks read what it did: the price it quoted, the day it booked,
		whether it asked its person first. It found two faults that are now fixed: a booking made a day off from the
		one asked for, and retries matched by an id a model could guess. It books, so it only runs against a local copy.
	</p>

	<h2>What is recorded for every model call</h2>
	<p>
		One log line per call, in one shape for both assistants, so "what did the AI do at 3pm" is one search:
	</p>
	<ul>
		<li>which assistant and which model;</li>
		<li>a trace id shared by every call of one request (the chat gives it back to the browser);</li>
		<li>how the call ended: an answer, a request for tools, a block, or an error;</li>
		<li>the names of the tools the model asked for;</li>
		<li>tokens in and out, and how long it took; for the back-office assistant, the cost.</li>
	</ul>
	<p>
		Not in these lines: what the visitor wrote, what the model answered, what went into a tool or came out of it,
		or an IP address. The question and the answer have a line of their own, under the same trace id, kept about 30
		days: see the <a href="/privacy">privacy page</a>.
	</p>

	<h2>What stops a runaway bill</h2>
	<ul>
		<li>Chat: {data.limits.chatPerMinute} messages a minute per visitor, {data.limits.chatPerDay} model calls a day.</li>
		<li>Other people's assistants: {data.limits.agentsPerMinute} requests a minute per address.</li>
		<li>
			Back-office assistant: {data.limits.opsRunsPerVisitor} runs a day per visitor and {data.limits.opsRunsPerDay} for the whole
			site; one run stops after {data.limits.opsMaxSteps} model calls or {data.limits.opsRunSeconds} seconds.
		</li>
		<li>The first time any limit is reached on a day, the owner gets an email naming it.</li>
	</ul>

	<p class="by"><a href="/built">How it's built</a> has the rest of the engineering.</p>
</section>

<style>
	.evals {
		max-width: 42rem;
		margin: 0 auto;
		padding: 1rem 0 2rem;
	}

	.kicker {
		margin: 0;
		font-size: 0.8rem;
		font-weight: 650;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}

	h2 {
		margin-top: 1.8rem;
	}

	h3 {
		margin: 1rem 0 0.3rem;
		font-size: 1rem;
		font-family: system-ui, sans-serif;
		font-weight: 650;
	}

	h3::first-letter {
		text-transform: uppercase;
	}

	p,
	li {
		line-height: 1.6;
	}

	.score {
		padding: 10px 14px;
		border: 1.5px solid var(--line);
		border-left: 5px solid var(--brand);
		border-radius: 10px;
		background: var(--paper);
	}

	.score strong {
		font-family: var(--hand);
		font-size: 1.5rem;
		font-weight: 400;
		margin-right: 4px;
	}

	.score.bad {
		border-left-color: var(--accent);
	}

	.score .muted {
		display: block;
		font-size: 0.88rem;
	}

	.cases {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.cases li {
		padding: 2px 0 2px 1.6em;
		text-indent: -1.6em;
	}

	.cases li > span[aria-hidden] {
		display: inline-block;
		width: 1.2em;
		text-indent: 0;
		color: var(--brand);
		font-weight: 700;
	}

	.cases li.failed > span[aria-hidden] {
		color: var(--accent);
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	code {
		font-size: 0.9em;
	}

	.by {
		margin-top: 1.6rem;
	}
</style>
