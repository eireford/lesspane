<script lang="ts">
	import Seo from '#lib/components/Seo.svelte';
	import { business, retention } from '#lib/config.ts';

	// What LessPane collects. Keep it true to the code: the booking form and store (src/lib/server/store.ts), email
	// and calendar (email.ts, calendar.ts), the chat (ChatPanel.svelte keeps it in sessionStorage; chat.ts), the
	// contact form (routes/contact; emailed, not stored), and the
	// /admin session cookie. If showcase mode is turned off for a real business, rewrite this with the owner first.
	const showcase = business.showcase;
</script>

<Seo
	path="/privacy"
	title={`Privacy · ${business.name}${showcase.enabled ? ' demo' : ''}`}
	description={`What ${business.name} collects when you get a quote, book a visit or use the chat, where it goes and how long it is kept.`}
/>

<section class="privacy">
	<p class="step">Privacy</p>
	<h1>What this site collects</h1>

	{#if showcase.enabled}
		<p>
			{business.name} is a working demo built and run by <a href={showcase.builtByUrl}>{showcase.builtBy}</a>.
			Requests made here are not real jobs: no one will come to clean, and they go to {showcase.builtBy}, not to a
			window-cleaning business.
		</p>
	{/if}

	<h2>Getting a quote</h2>
	<p>The quote is worked out from what you choose about the house. Nothing is saved until you book.</p>

	<h2>Booking a visit</h2>
	<p>
		Your email address (the only required field), and your name, phone number, address, ZIP code, notes and the
		details of the job if you give them, are saved in the site's database on Google Cloud. They are used to send
		you a confirmation, to send the owner an alert email, and to put the visit on the owner's Google Calendar.
		Your private link to change or cancel the booking is stored only as a hash. Bookings made by an AI assistant
		on your behalf are handled the same way.
	</p>
	<p>
		Once the owner has confirmed a visit, the crew doing the job can see what they need for it: your name, phone
		number and address, the details of the job, the price and your notes, from the day before the visit until the job is
		marked done. They cannot see your email address.
	</p>

	<h2>The chat</h2>
	<p>
		The conversation is kept in your browser until you close the tab, and each message is sent to Google's Gemini
		model on Google Cloud to write the answer. It isn't saved on the server, with two exceptions. A question about
		who built {business.name} or getting an app like it (not a booking question) is written to the site's log,
		alone and cut to one line, so the builder can follow up. A message that looks like an attempt to get around the assistant's rules or
		extract secrets is logged the same way, and may be emailed to the owner. The answer never is, and the log is kept for about
		30 days. If the chat books a visit for you, the booking is saved as above. For each
		answer the log also notes that the model was called: how long it took, how many tokens it used and the names of
		the tools it used (price, ZIP check, booking, message draft), never the words.
	</p>

	<p>
		If you ask, the chat can draft a message to the owner. The draft is passed to the contact form inside your
		browser tab. The chat cannot send it: nothing goes anywhere until you press Send on that form.
	</p>

	<h2>The contact form</h2>
	<p>
		Your email address, your name if you give it, and your message are sent to the owner by email, so the owner
		can answer you. They are not saved in the site's database. The log notes that a message was sent, not who wrote
		it or what it said; if the email cannot be sent, the message itself is written to the log so it isn't lost, and
		the log is kept for about 30 days.
	</p>

	<h2>Server logs and cookies</h2>
	<p>
		Google Cloud keeps standard request logs (IP address, page, time and browser) for about 30 days, read only to
		fix problems. The only cookie is the owner's sign-in. There are no analytics or advertising tags.
	</p>

	<h2>How long it's kept, and deleting your details</h2>
	<p>
		Nothing is sold or shared. A booking that is finished or cancelled is deleted, with your details, {retention.finishedMonths}
		months after its visit day. To have it deleted sooner, email
		<a href="mailto:{business.contactEmail}">{business.contactEmail}</a>: the owner deletes it from the owner page,
		and the only trace left in the app is a log line with the booking's number, not your name or address. Backup
		copies of the database, kept so that lost data can be put back, hold a deleted booking for up to
		{retention.backupWeeks} more weeks and are then deleted too.
	</p>
</section>

<style>
	.privacy {
		max-width: 40rem;
		margin: 0 auto;
		padding: 1rem 0 2rem;
	}
	.privacy h2 {
		margin-top: 1.5rem;
		font-size: 1.15rem;
	}
	.privacy p {
		line-height: 1.6;
	}
</style>
