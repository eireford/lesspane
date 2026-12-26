<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import Seo from '#lib/components/Seo.svelte';
	import { business, contactForm } from '#lib/config.ts';
	import { DRAFT_EVENT, DRAFT_KEY, cleanDraft } from '#lib/contact-message.ts';
	import type { ActionData } from './$types';

	// A message to the owner. The chat assistant can draft one: it leaves the draft in this tab's sessionStorage
	// (never in the address bar) and this page puts it in the form for the person to read, change and send.

	let { form }: { form: ActionData } = $props();
	const showcase = business.showcase;

	const errors = $derived((form && 'errors' in form ? form.errors : {}) as Record<string, string>);
	let name = $state('');
	let email = $state('');
	let message = $state('');
	let drafted = $state(false);
	let submitting = $state(false);
	const sent = $derived(!!form && 'sent' in form && form.sent);

	function takeDraft() {
		try {
			const draft = cleanDraft(JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null'));
			sessionStorage.removeItem(DRAFT_KEY);
			return draft;
		} catch {
			return null;
		}
	}

	/** Puts a waiting draft in the form. It is cleaned again here because storage can hold anything. */
	function useDraft() {
		const draft = takeDraft();
		if (!draft) return;
		message = draft.message;
		if (draft.name) name = draft.name;
		if (draft.email) email = draft.email;
		drafted = true;
	}

	// In the browser: when the page opens, and again when the chat hands over a draft while the form is open
	// (the customer pressed the chat's button, so replacing what is in the box is what they asked for).
	$effect(() => {
		useDraft();
		window.addEventListener(DRAFT_EVENT, useDraft);
		return () => window.removeEventListener(DRAFT_EVENT, useDraft);
	});

	// A refused submit gives back what was typed.
	$effect(() => {
		const values = form && 'values' in form ? form.values : null;
		if (!values) return;
		name = values.name;
		email = values.email;
		message = values.message;
	});
</script>

<Seo
	path="/contact"
	title={`Contact · ${business.name}${showcase.enabled ? ' demo' : ''}`}
	description={`Send ${business.name} a message. The chat assistant can draft it for you; you read it and send it.`}
/>

<section class="contact">
	<p class="step">Contact</p>
	<h1>Send us a message</h1>

	{#if sent}
		<div class="card stack done" role="status">
			<p class="cue"><Icon name="check" size={18} /><span class="label">Sent</span></p>
			<p>Thanks. Your message is on its way to the owner, who will answer by email.</p>
			<p><a class="btn ghost" href="/">Back to the start</a></p>
		</div>
	{:else}
		{#if showcase.enabled}
			<p class="muted">
				{business.name} is a working demo, so your message goes to <a href={showcase.builtByUrl}>{showcase.builtBy}</a>, who
				built it, not to a window-cleaning business.
			</p>
		{/if}
		<form
			method="POST"
			class="card stack"
			novalidate
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
				};
			}}
		>
			{#if form && 'message' in form && form.message}
				<p class="alert" role="alert">{form.message}</p>
			{/if}
			{#if drafted}
				<p class="drafted" role="status">
					<Icon name="chat" size={18} />
					<span>The chat assistant wrote this draft. Read it, change anything you like, then send it. Nothing has been sent yet.</span>
				</p>
			{/if}

			<div class="honeypot" aria-hidden="true">
				<label for="company">Company</label>
				<input id="company" name="company" type="text" tabindex="-1" autocomplete="off" />
			</div>

			<div>
				<label for="email">Your email <span class="muted">(so we can answer)</span></label>
				<input id="email" name="email" type="email" autocomplete="email" required bind:value={email} aria-invalid={!!errors.email} aria-describedby={errors.email ? 'email-error' : undefined} />
				{#if errors.email}<p class="error" id="email-error">{errors.email}</p>{/if}
			</div>
			<div>
				<label for="name">Your name <span class="muted">(optional)</span></label>
				<input id="name" name="name" type="text" autocomplete="name" maxlength={contactForm.maxNameChars} bind:value={name} />
			</div>
			<div>
				<label for="message">Message</label>
				<textarea id="message" name="message" rows="8" required maxlength={contactForm.maxMessageChars} bind:value={message} aria-invalid={!!errors.message} aria-describedby={errors.message ? 'message-error' : 'message-count'}></textarea>
				{#if errors.message}<p class="error" id="message-error">{errors.message}</p>{/if}
				<p class="fine muted" id="message-count">{message.length} of {contactForm.maxMessageChars} characters</p>
			</div>

			<button class="btn block" type="submit" disabled={submitting}>
				{#if submitting}…{:else}<Icon name="send" /> Send message{/if}
			</button>
			<p class="fine muted">
				It goes to the owner by email and isn't kept on this site. <a href="/privacy">Privacy</a> · or email
				<a href="mailto:{business.contactEmail}">{business.contactEmail}</a>
			</p>
		</form>
	{/if}
</section>

<style>
	.contact {
		max-width: 560px;
		margin: 0 auto;
	}

	label {
		display: block;
		margin-bottom: 4px;
		font-weight: 600;
	}

	label .muted {
		font-weight: 400;
	}

	input:not([type='hidden']),
	textarea {
		width: 100%;
	}

	.drafted {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		padding: 10px 12px;
		border: 2px dashed var(--ink);
		border-radius: var(--sketchy);
		background: var(--paper);
	}

	.fine {
		font-size: 0.85rem;
		margin-top: 4px;
	}
</style>
