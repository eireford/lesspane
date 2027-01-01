<script lang="ts">
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import LayoutSketch from '#lib/components/LayoutSketch.svelte';
	import Seo from '#lib/components/Seo.svelte';
	import SketchDefs from '#lib/components/SketchDefs.svelte';
	import { business, pricing } from '#lib/config.ts';
	import { BUCKETS, MAX_SIDES, PACKAGES, defaultLayout, totalWindows } from '#lib/layout.ts';
	import { computeQuote, formatUsd } from '#lib/pricing.ts';
	import { appVersion } from '#lib/version.ts';

	// lesspane.com/deck: the feature tour, one section after another, for someone who wants more than the video.
	// It lives in the app (not in an outside slide deck) so every price and number comes from config.ts and
	// can't go stale, and a visitor is never sent to another site to read it.
	const packages = PACKAGES.map((p) => {
		const windows = totalWindows(p.layout);
		return { ...p, windows, price: computeQuote({ windows, stories: p.layout.floors, service: 'exterior', addons: [] }).total };
	});
	const house = defaultLayout(2, 4);
	const ranges = BUCKETS.map((b) => b.label.toLowerCase()).join(', ');

	const extras: { icon: IconName; label: string; price: string }[] = [
		{ icon: 'hand', label: 'Inside too', price: `+${Math.round((pricing.serviceFactor.interior_exterior - 1) * 100)}%` },
		...(
			[
				['mesh', 'screens'],
				['track', 'tracks'],
				['drop', 'hard_water']
			] as const
		).map(([icon, key]) => ({ icon, label: pricing.addOns[key].label, price: `+$${pricing.addOns[key].price} a ${pricing.addOns[key].per}` }))
	];

	type Tile = { icon: IconName; title: string; text: string };

	const steps: Tile[] = [
		{ icon: 'home', title: 'Describe your house', text: 'Floors, sides and roughly how many windows' },
		{ icon: 'sparkle', title: 'See your price', text: 'Straight away, with no account' },
		{ icon: 'calendar', title: 'Pick a time', text: 'A day, then morning or afternoon' },
		{ icon: 'phone', title: 'We confirm the time', text: 'No payment until the job is done' }
	];

	const gestures: Tile[] = [
		{ icon: 'heart', title: 'Keep', text: 'Each step starts on a sensible guess for a typical house.' },
		{ icon: 'swipe', title: 'Change', text: 'Swipe left or right, tap ‹ ›, or use the arrow keys.' },
		{ icon: 'up', title: 'Skip ahead', text: 'Use the suggested counts for the rest and jump to the price.' }
	];

	const booking: Tile[] = [
		{ icon: 'sun', title: 'Morning', text: '8am to 12pm' },
		{ icon: 'sunset', title: 'Afternoon', text: '12pm to 5pm' },
		{ icon: 'pin', title: 'Where and who', text: 'Address, mobile and email, each with a reason why' }
	];

	const manage: Tile[] = [
		{ icon: 'mail', title: 'A private link', text: 'The confirmation email carries a private link to the booking.' },
		{ icon: 'calendar', title: 'Move or cancel', text: 'Move it to another day, or cancel with a confirm step.' },
		{ icon: 'check', title: 'Safe by design', text: 'Only a fingerprint of the link is stored, so a leaked database can’t open bookings.' }
	];

	const owner: Tile[] = [
		{ icon: 'mail', title: 'Gmail', text: 'Customer emails come from the business’s own address; the owner gets an alert for every request.' },
		{ icon: 'calendar', title: 'Calendar', text: 'Each booking appears, tentative until confirmed, and moves or disappears with the customer’s changes.' },
		{ icon: 'note', title: 'Admin', text: 'One list of requests to confirm, mark done or cancel.' }
	];

	const crew: Tile[] = [
		{ icon: 'calendar', title: 'Today and tomorrow', text: 'The confirmed visits, mornings first, each with its time window.' },
		{ icon: 'pin', title: 'Everything for the job', text: 'The address with a map link, who to ask for and their phone, the house, the extras, what to collect and the customer’s notes.' },
		{ icon: 'check', title: 'One button', text: '“Mark done”. The crew can’t confirm, cancel or change a booking, and gets none of the owner’s other pages.' }
	];

	const office: Tile[] = [
		{ icon: 'mail', title: 'It does the filing', text: 'Claude sorts the inbox, drafts invoices, matches bank payments and files expenses on its own.' },
		{ icon: 'hand', title: 'It asks before it sends', text: 'Every email, booking, reschedule and invoice waits in a queue for the owner to approve, edit or reject.' },
		{ icon: 'check', title: 'It can’t be talked into things', text: 'Messages are treated as untrusted text. The sample inbox includes one that tries to give it orders.' }
	];
</script>

<Seo
	path="/deck"
	title="LessPane · The feature tour"
	description="A walk through LessPane: how a customer gets a window-cleaning price and books, what the owner sees, and how changes are released."
/>

<SketchDefs />

<article class="tour">
	<header class="cover">
		<img src="/icon.svg" alt="" width="88" height="88" />
		<div>
			<h1>LessPane, the feature tour</h1>
			<p class="lede">Clean windows, priced in a minute.</p>
			<p>
				Window cleaning for Maryland’s Eastern Shore. Customers see a price, pick a time and book in one sitting: no account, no
				payment up front, no waiting for a callback.
			</p>
		</div>
	</header>

	<section>
		<p class="kicker">How it works</p>
		<h2>Four steps, one sitting</h2>
		<ol class="tiles four">
			{#each steps as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ol>
		<p>Every step says why we’re asking, so customers know what each answer is for.</p>
	</section>

	<section>
		<p class="kicker">Way in no. 1</p>
		<h2>Start from a ready-made package</h2>
		<div class="trio">
			{#each packages as p (p.id)}
				<figure>
					<span class="frame"><LayoutSketch layout={p.layout} mode="floors" /></span>
					<figcaption>
						<strong>{p.name}</strong>
						<span>{p.layout.floors} {p.layout.floors === 1 ? 'floor' : 'floors'} · {p.windows} windows</span>
						<span class="price">{formatUsd(p.price)}</span>
					</figcaption>
				</figure>
			{/each}
		</div>
		<p>One tap opens the estimate, ready to add extras or adjust. These prices are worked out from the current settings as you read this.</p>
	</section>

	<section>
		<p class="kicker">Way in no. 2</p>
		<h2>Or answer three quick questions</h2>
		<div class="trio">
			<figure>
				<span class="frame"><LayoutSketch layout={house} mode="floors" /></span>
				<figcaption><strong>1 · Floors</strong><span>1 to 3</span></figcaption>
			</figure>
			<figure>
				<span class="frame"><LayoutSketch layout={house} mode="sides" /></span>
				<figcaption><strong>2 · Sides</strong><span>up to {MAX_SIDES}</span></figcaption>
			</figure>
			<figure>
				<span class="frame"><LayoutSketch layout={house} mode="wall" side={0} floor={1} /></span>
				<figcaption><strong>3 · Windows</strong><span>per side and floor</span></figcaption>
			</figure>
		</div>
		<p>Windows come in easy ranges ({ranges}), so nobody has to count panes. The pencil sketch of the house redraws as each answer comes in.</p>
	</section>

	<section>
		<p class="kicker">Every step</p>
		<h2>Accept the default, or nudge it</h2>
		<ul class="tiles">
			{#each gestures as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ul>
		<p>Every gesture has a tap and keyboard equivalent, and every icon has a spoken label for screen readers.</p>
	</section>

	<section>
		<p class="kicker">The estimate</p>
		<h2>A price, with extras one tap away</h2>
		<ul class="extras">
			{#each extras as x}
				<li><Icon name={x.icon} size={22} /><span>{x.label}</span><span class="price small">{x.price}</span></li>
			{/each}
		</ul>
		<p>
			From ${pricing.perWindow} a window outside, a little more for upper floors, {formatUsd(pricing.minimum)} minimum, rounded to ${pricing.roundTo}.
			The server works out every price itself. It never trusts a number sent from the browser.
		</p>
	</section>

	<section>
		<p class="kicker">Booking</p>
		<h2>Pick a day, drag the sun</h2>
		<ul class="tiles">
			{#each booking as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ul>
		<p>
			Customers can book from {business.bookingWindowDays.min} to {business.bookingWindowDays.max} days ahead. Addresses outside the
			Eastern Shore’s nine counties are caught before the request is sent, and no payment is taken online.
		</p>
	</section>

	<section>
		<p class="kicker">After booking</p>
		<h2>Change or cancel from the email</h2>
		<ul class="tiles">
			{#each manage as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ul>
		<p>No customer accounts, and no passwords to forget.</p>
	</section>

	<section>
		<p class="kicker">For the business</p>
		<h2>Connected to Google Workspace</h2>
		<ul class="tiles">
			{#each owner as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ul>
		<p>
			<a href="/owner">See the owner’s side yourself</a>, with made-up sample requests: confirm or cancel one and the calendar follows.
			Nothing is saved and nothing is sent.
		</p>
	</section>

	<section>
		<p class="kicker">For the business · the crew</p>
		<h2>A page for the people on the truck</h2>
		<ul class="tiles">
			{#each crew as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ul>
		<p><a href="/owner/crew">See what the crew sees</a>, with made-up visits.</p>
	</section>

	<section>
		<p class="kicker">For the business · AI</p>
		<h2>An assistant for the paperwork</h2>
		<ul class="tiles">
			{#each office as t}
				<li><Icon name={t.icon} size={30} /><strong>{t.title}</strong><span>{t.text}</span></li>
			{/each}
		</ul>
		<p>
			<a href="/owner/assistant">Try the back-office assistant</a>: one click loads a made-up busy morning and sets it to work. You
			approve or reject what it proposes.
		</p>
	</section>

	<section>
		<p class="kicker">Releases</p>
		<h2>Staging first, then production</h2>
		<ol class="flow">
			<li><strong>Change</strong><span>Checked locally: type check, tests, build and a browser run-through</span></li>
			<li><strong>Staging</strong><span>An unlisted copy, deployed on every push, with its own data, hidden from search</span></li>
			<li><strong>lesspane.com</strong><span>Production, only when a version is tagged. You are reading version {appVersion}.</span></li>
		</ol>
		<p>Both run on Google Cloud Run and deploy automatically from GitHub. <a href="/built">How it’s built</a> has the detail.</p>
	</section>

	<section class="finish">
		<h2>Try it in a minute</h2>
		<p class="links">
			<a class="try" href="/" data-sveltekit-reload><Icon name="window" size={20} /> Get a price</a>
			<a href="/owner">The owner’s side <Icon name="right" size={18} /></a>
			<a href="/video">The 37-second video <Icon name="right" size={18} /></a>
		</p>
		<p>Questions: <a href="mailto:{business.contactEmail}">{business.contactEmail}</a></p>
	</section>
</article>

<style>
	.tour {
		display: grid;
		gap: 36px;
	}

	.cover {
		display: flex;
		align-items: center;
		gap: 18px;
	}

	.cover img {
		flex: none;
		border-radius: 18px;
	}

	section,
	.cover > div {
		display: grid;
		gap: 12px;
	}

	section {
		padding-top: 28px;
		border-top: 1px dashed var(--line);
	}

	h1,
	h2 {
		margin: 0;
		font-family: var(--hand);
		font-weight: 400;
		line-height: 1.1;
	}

	h1 {
		font-size: clamp(2rem, 9vw, 2.8rem);
	}

	h2 {
		font-size: clamp(1.6rem, 7vw, 2.1rem);
	}

	p {
		margin: 0;
		color: var(--ink-soft);
	}

	.lede {
		font-family: var(--hand);
		font-size: 1.5rem;
		color: var(--brand);
	}

	.kicker {
		font-size: 0.8rem;
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--danger);
	}

	.tiles,
	.extras,
	.flow {
		display: grid;
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tiles {
		grid-template-columns: repeat(3, 1fr);
	}

	.tiles.four {
		grid-template-columns: repeat(4, 1fr);
	}

	.tiles li,
	.flow li {
		display: grid;
		align-content: start;
		gap: 4px;
		padding: 14px 12px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		background: var(--brand-soft);
		box-shadow: var(--shadow);
	}

	.tiles :global(svg) {
		color: var(--brand);
	}

	.tiles strong,
	.flow strong {
		font-family: var(--hand);
		font-size: 1.25rem;
		font-weight: 400;
		line-height: 1.15;
	}

	.tiles span,
	.flow span {
		font-size: 0.9rem;
		color: var(--ink-soft);
		line-height: 1.35;
	}

	.flow {
		grid-template-columns: repeat(3, 1fr);
	}

	.flow li {
		background: var(--paper);
	}

	.flow li:last-child {
		background: var(--brand-soft);
	}

	.extras li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		box-shadow: var(--shadow);
	}

	.extras li span:first-of-type {
		flex: 1;
	}

	.extras :global(svg) {
		color: var(--lake);
	}

	.trio {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
	}

	figure {
		display: grid;
		align-content: start;
		gap: 6px;
		margin: 0;
	}

	.frame {
		display: block;
		border: 1.5px solid var(--ink);
		border-radius: var(--sketchy);
		overflow: hidden;
	}

	figcaption {
		display: grid;
		justify-items: center;
		text-align: center;
		font-size: 0.85rem;
		color: var(--ink-soft);
	}

	figcaption strong {
		font-family: var(--hand);
		font-size: 1.15rem;
		font-weight: 400;
		color: var(--ink);
	}

	.price {
		font-family: var(--hand);
		font-size: 1.3rem;
		color: var(--ink);
		background: linear-gradient(transparent 55%, var(--highlight) 55%, var(--highlight) 92%, transparent 92%);
	}

	.price.small {
		font-size: 1.1rem;
		white-space: nowrap;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 20px;
		font-family: var(--hand);
		font-size: 1.25rem;
	}

	.links a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--ink);
	}

	.try {
		padding: 8px 16px;
		border: 2px solid var(--ink);
		border-radius: var(--sketchy);
		background: var(--brand);
		color: var(--brand-ink) !important;
		text-decoration: none;
		box-shadow: var(--shadow);
	}

	@media (max-width: 560px) {
		.tiles,
		.tiles.four,
		.flow {
			grid-template-columns: 1fr;
		}

		.tiles li {
			grid-template-columns: auto 1fr;
			column-gap: 12px;
		}

		.tiles :global(svg) {
			grid-row: span 2;
		}
	}

	@media (max-width: 420px) {
		.cover {
			flex-direction: column;
			align-items: flex-start;
		}
	}
</style>
