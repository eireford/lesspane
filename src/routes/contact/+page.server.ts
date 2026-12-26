import { fail } from '@sveltejs/kit';
import { business, contactForm } from '#lib/config.ts';
import { parseContactMessage } from '#lib/contact-message.ts';
import { limitReached } from '#lib/server/alerts.ts';
import { SharedLimits, clientIp } from '#lib/server/assistant/limits.ts';
import { sendContactMessage } from '#lib/server/email.ts';
import type { Actions } from './$types';

// The contact form: a message to the owner by email. Nothing is saved in the database. The chat assistant can
// draft the message (the browser carries the draft here; see ChatPanel.svelte), but only this action sends one,
// and only when a person submits the form.

/** Per visitor a minute and for the whole site a day, counted across instances like the chat's limits. */
const limits = new SharedLimits('contact', contactForm.perMinute, contactForm.perDay);

const byEmail = `Please email ${business.contactEmail} instead.`;

/** One log line per message: what happened, never who wrote or what they said. */
const record = (outcome: string) => console.log(JSON.stringify({ severity: 'INFO', message: `contact form: ${outcome}`, component: 'contact-form', outcome }));

export const actions: Actions = {
	default: async ({ request, url, getClientAddress }) => {
		const form = await request.formData();

		// Bots fill every field; people never see this one. The bot is told it worked.
		if (String(form.get('company') ?? '') !== '') {
			record('honeypot');
			return { sent: true };
		}

		const parsed = parseContactMessage(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: parsed.values });

		if (!(await limits.allowRequest(clientIp(request, getClientAddress)))) {
			await limitReached('contact-per-minute');
			record('per-minute limit');
			return fail(429, { message: `That's a lot of messages at once. Wait a minute and try again. ${byEmail}`, values: parsed.value });
		}
		if (!(await limits.allowModelCall())) {
			await limitReached('contact-daily');
			record('daily limit');
			return fail(503, { message: `The contact form has taken all it can for today. ${byEmail}`, values: parsed.value });
		}

		const result = await sendContactMessage(parsed.value, url.origin);
		if (result.outcome === 'failed') {
			record('failed');
			return fail(502, { message: `We couldn't send your message. ${byEmail}`, values: parsed.value });
		}
		record(result.outcome);
		return { sent: true };
	}
};
