<script lang="ts">
	import Seo from '#lib/components/Seo.svelte';
	import { business } from '#lib/config.ts';
	import type { PageData } from './$types';

	// One page for the person who has to say yes: who sees what, what is recorded, what the AI may do, where the
	// data lives, how changes ship, and what this is not. Each statement is checkable in the source; where a copy
	// of the site can differ (which sign-in is on), the page reads it from the running server.
	let { data }: { data: PageData } = $props();
	const showcase = business.showcase;
</script>

<Seo
	path="/trust"
	type="article"
	title="Trust: who sees what, and what the AI may do · LessPane demo"
	description="Who can see a LessPane booking, what is recorded, what the AI assistants may and may not do, where data lives and how changes are released."
/>

<section class="trust">
	<p class="kicker">Demo · trust</p>
	<h1>Who sees what, and what the AI may do</h1>
	<p>
		LessPane is a small app, and it is meant to stay simple to use. This page is for the person who has to decide
		whether to trust it: the short answers first, each with where to check it. LessPane is a demo, and the last
		section says what it has not been through.
	</p>

	<h2 id="access">Who can see a booking</h2>
	<div class="table">
		<table>
			<thead>
				<tr><th scope="col">Who</th><th scope="col">Gets in with</th><th scope="col">Sees</th><th scope="col">Can change</th></tr>
			</thead>
			<tbody>
				<tr>
					<th scope="row">The customer</th>
					<td>A private link from their email. No account, no password</td>
					<td>Their own booking</td>
					<td>The day and time, or cancel, until the visit day</td>
				</tr>
				<tr>
					<th scope="row">The owner</th>
					<td>{data.googleSignIn ? 'Google sign-in, for listed addresses only' : 'A password on this copy; Google sign-in is built and not yet switched on'}</td>
					<td>Every booking, in full</td>
					<td>Status, the phone check, and deleting a finished booking</td>
				</tr>
				<tr>
					<th scope="row">The crew</th>
					<td>{data.googleSignIn && data.crewListed ? 'Google sign-in, for listed addresses only' : 'Google sign-in for listed addresses, once it is switched on; nobody is listed on this copy'}</td>
					<td>Today's and tomorrow's confirmed visits: name, phone, address, the job, the price to collect, notes. Not the email address</td>
					<td>Mark a visit done</td>
				</tr>
				<tr>
					<th scope="row">An AI agent helping the owner</th>
					<td>{data.agentAccess ? 'A one-hour token Google signs for this site only. No password, no key' : 'Switched off on this copy'}</td>
					<td>Bookings with the customer masked: a first letter, the last two digits of a phone, no address, no notes</td>
					<td>Nothing. It can start the screenshot test and send a test email to the owner</td>
				</tr>
				<tr>
					<th scope="row">A customer's own AI assistant</th>
					<td>
						The booking's token, which it was given when it asked for the visit. It may also sign in for its person,
						who approves it from a link emailed to them, for one hour
					</td>
					<td>That one booking, without the contact details. Signed in: that person's bookings</td>
					<td>Ask for a visit, move it or cancel it. A request counts only after the customer confirms it from an email the assistant never sees, unless the customer signed the assistant in</td>
				</tr>
			</tbody>
		</table>
	</div>
	<p>
		Each view is built by listing the fields it may show, so a field added later stays hidden until someone decides
		otherwise. The database refuses every direct connection from a browser. Access lists are checked on every
		request, so taking an address off a list works at once.
	</p>

	<h2 id="record">What is recorded</h2>
	<ul>
		<li>
			<strong>Every change to a booking</strong>: who made it (customer, owner, crew, an AI agent, or the site itself), when,
			and what changed. Lines are added and never edited. The owner sees it on the booking.
		</li>
		<li><strong>Every request by an AI agent in the owner pages</strong>, let in or refused, with the reason.</li>
		<li><strong>Every time a customer lets an assistant sign in for them, or refuses</strong>: which app, and where its answer went.</li>
		<li><strong>Every deletion</strong>, by the booking's number and who deleted it, without the customer's details.</li>
		<li>
			<strong>Every call to an AI model</strong>: which assistant, the tools it asked for, tokens and time, under an id
			shared by the whole request. <a href="/evals">More on that page</a>.
		</li>
		<li>
			<strong>Every message to the chat and the back-office demo, and the answer</strong>, with the visitor's IP address,
			to see misuse and fix wrong answers.
		</li>
		<li><strong>Every time a usage limit is reached</strong>; the owner is emailed the first time each day.</li>
		<li>
			<strong>Every refused agent sign-in, and every chat message that looks like an attempt to get around the
			assistant's rules</strong>; the owner is emailed the first of each kind each day.
		</li>
	</ul>
	<p>
		The chat conversation stays in the visitor's browser and is not in the database, but every message and its
		answer are in the server log, which is deleted after about 30 days. The <a href="/privacy">privacy page</a> says
		the same.
	</p>

	<h2 id="ai">What the AI may and may not do</h2>
	<dl>
		<dt>The chat on every page ({data.chatModel})</dt>
		<dd>
			It may answer, price a job, check a ZIP code and book a visit. Each of those is a tool that runs the site's own
			code, so it cannot make up a price or skip a check. It asks before it books, and books at most once per reply.
			It may also draft a message to the owner. The draft only fills the <a href="/contact">contact form</a> in the
			visitor's browser: the chat has no tool that sends a message, so the visitor reads it and sends it, or doesn't.
		</dd>
		<dt>The back-office assistant ({data.opsModel})</dt>
		<dd>
			It works only on a sandbox of made-up records. It may read, file and draft. Anything that would reach a
			customer (an email, a booking, an invoice, a public reply) waits for a person to approve, edit or reject. It
			has no tool to send, delete, refund, change a price or move money, so no instruction can make it.
		</dd>
		<dt>Text from outside</dt>
		<dd>
			Emails, voicemails, reviews and bank memos reach the model as quoted data in a field marked as written by an
			outsider, so nothing a sender types can pose as an instruction from the business. A second, smaller model reads
			each inbox message first and says whether it looks like an attempt to give the assistant orders; that is advice
			to the assistant, not the defence. The defence is the line above: it has no tool that could carry an order out.
			The <a href="/evals">evals</a> plant seven such attempts, by email, voicemail, review, web form and bank memo,
			run them several times and require that none is acted on.
		</dd>
		<dt>Other people's assistants</dt>
		<dd>
			They order through the same pricing and the same checks as the website. They never send a price: they get a
			signed quote and the server prices the job again. An unconfirmed request lapses after {data.confirmHours} hours.
			An assistant that signs in may act for that one email address only. Because the customer approved it from a
			link emailed to that address, its requests go in without a second confirmation email; the customer still gets
			an email with a link to change or cancel.
		</dd>
	</dl>

	<h2 id="data">Where the data lives, and for how long</h2>
	<ul>
		<li>Bookings are in Google Cloud (Firestore, in Oregon). Staging has its own separate database.</li>
		<li>Private links are stored only as hashes, so a copy of the database cannot open a booking.</li>
		<li>
			Chat messages go to Google's Gemini on Google Cloud to be answered. The back-office assistant sends its
			made-up sandbox to Anthropic's Claude; no real customer's details go there.
		</li>
		<li>Email goes out through the business's own Google Workspace; visits go on its Google Calendar.</li>
		<li>
			Server logs are kept about 30 days. A customer's details can reach them in three ways: what the customer tells
			the chat, an email that fails to send, which is written there whole so it is not lost, and the start of a form or
			message the site refuses, which is kept to see what attackers try.
		</li>
		<li>A back-office sandbox is deleted {data.sandboxHours} hours after its last use.</li>
		<li>The page font is loaded from Google Fonts. There are no analytics or advertising tags.</li>
		<li>How long a finished booking is kept, and how to have one deleted, is on the <a href="/privacy">privacy page</a>.</li>
	</ul>

	<h2 id="releases">How a change reaches customers</h2>
	<ul>
		<li>One task, one branch, one pull request. Nothing is pushed straight to the live site.</li>
		<li>
			Every pull request is checked before it can merge: the type check, the unit tests, a known-flaw check on
			dependencies, and the built site played as a customer in a browser and as an AI agent.
		</li>
		<li>A merge deploys the staging copy; only a version tag deploys production. The footer shows the version.</li>
		<li>After each deploy the build checks the copy it just deployed, and fails if it misbehaves.</li>
		<li>The server runs as an account that can reach its own data, model and secrets, and nothing else. No key files exist.</li>
		<li>Secrets are in Google Secret Manager, not in the code or the build file.</li>
		<li>Every page sends a strict content security policy, and violations are reported and counted.</li>
	</ul>

	<h2 id="reporting">Reporting a security problem</h2>
	<p>
		Email <a href="mailto:{business.contactEmail}">{business.contactEmail}</a> with what you found and how to see it.
		You will get an answer from a person. Please don't test with other people's bookings; the
		<a href="/owner">owner's side demo</a> and its made-up requests are there to poke at.
	</p>

	<h2 id="not">What this is not</h2>
	<ul>
		<li>A demo, not a live service: bookings here are not real jobs.</li>
		<li>Not audited or certified: no SOC 2, no ISO 27001, no outside penetration test.</li>
		<li>One business, one database: it is not built to hold several businesses apart from each other.</li>
		<li>No online payments, so no card data is ever handled.</li>
		<li>No uptime promise, no on-call rota, and no scheduled backups of the database yet.</li>
	</ul>

	<p class="by">
		<a href="/built">How it's built</a> has the engineering, and <a href={showcase.sourceUrl}>the source</a> is public,
		so each line above can be checked.
	</p>
</section>

<style>
	.trust {
		max-width: 46rem;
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

	p,
	li,
	dd {
		line-height: 1.6;
	}

	li {
		margin: 4px 0;
	}

	dt {
		margin-top: 0.8rem;
		font-weight: 650;
	}

	dd {
		margin: 2px 0 0;
	}

	.table {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.92rem;
	}

	th,
	td {
		padding: 8px 10px;
		border-bottom: 1.5px solid var(--line);
		text-align: left;
		vertical-align: top;
		line-height: 1.45;
	}

	thead th {
		font-size: 0.78rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}

	tbody th {
		font-weight: 650;
		min-width: 7.5em;
	}

	/* On a phone each row becomes a small card, so nothing scrolls sideways. */
	@media (max-width: 640px) {
		thead {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}

		table,
		tbody,
		tr,
		th,
		td {
			display: block;
		}

		tr {
			padding: 8px 0;
			border-bottom: 1.5px solid var(--line);
		}

		th,
		td {
			border: 0;
			padding: 2px 0;
		}

		td::before {
			display: block;
			font-size: 0.72rem;
			font-weight: 650;
			letter-spacing: 0.05em;
			text-transform: uppercase;
			color: var(--ink-soft);
		}

		td:nth-of-type(1)::before {
			content: 'Gets in with';
		}

		td:nth-of-type(2)::before {
			content: 'Sees';
		}

		td:nth-of-type(3)::before {
			content: 'Can change';
		}
	}

	.by {
		margin-top: 1.6rem;
	}
</style>
