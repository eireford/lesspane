import * as env from '$app/env/private';
import { business } from '#lib/config.ts';
import { googleFetch, SCOPES } from './google';
import { APPROVAL_MINUTES } from './oauth.ts';
import {
	agentSignIn,
	agentRequestCheck,
	changeEmails,
	customerConfirmation,
	ownerAgentDeclined,
	ownerAgentPending,
	ownerAlert,
	ownerContactMessage,
	ownerLimitReached, ownerSecurityEvent,
	ownerSendFailure,
	ownerTestEmail,
	type Email
} from './messages';
import { rawEmail } from './mime';
import type { QuoteRequest } from './store';

const FROM = () => env.EMAIL_FROM || 'LessPane <hello@lesspane.com>';

/**
 * Every email to the owner starts with "[LessPane]" ("[LessPane staging]" on lesspane.net), so it's easy to spot
 * and to filter once it also reaches their personal inbox (hub docs/notifications.md).
 */
export const ownerPrefix = () => `[LessPane${env.APP_ENV === 'staging' ? ' staging' : ''}] `;
const toOwner = (email: Email): Email => ({ ...email, subject: ownerPrefix() + email.subject });
const isOwner = (email: Email) => !!env.OWNER_EMAIL && email.to.toLowerCase() === env.OWNER_EMAIL.toLowerCase();

export type SendOutcome = { outcome: 'sent' | 'logged' } | { outcome: 'failed'; error: string };

/**
 * Sends one email, picking the first that's configured:
 *   GMAIL_USER     → Gmail API as that Google Workspace user (domain-wide delegation; see google.ts). The
 *                    From address (EMAIL_FROM) must be one of that user's send-as addresses.
 *   RESEND_API_KEY → Resend's HTTP API.
 *   neither        → logged, so local development works with no email account.
 * Never throws: a failed email must not lose a booking request. Failures log the email so it isn't lost, and an
 * email to a customer that fails is reported to the owner by email (if that fails too, the log has both).
 */
async function send(email: Email): Promise<SendOutcome> {
	const result = await deliver(email);
	if (result.outcome === 'failed' && env.OWNER_EMAIL && !isOwner(email)) {
		await deliver(toOwner(ownerSendFailure(email, env.OWNER_EMAIL, result.error)));
	}
	return result;
}

async function deliver(email: Email): Promise<SendOutcome> {
	const log = (why: string) => console.info(`[email:${why}] to=${email.to} subject="${email.subject}"\n${email.text}`);
	try {
		if (env.GMAIL_USER) {
			await googleFetch(env.GMAIL_USER, SCOPES.gmail, `https://gmail.googleapis.com/gmail/v1/users/me/messages/send`, {
				method: 'POST',
				body: JSON.stringify({ raw: rawEmail({ from: FROM(), ...email }) })
			});
			return { outcome: 'sent' };
		}
		if (env.RESEND_API_KEY) {
			const res = await fetch('https://api.resend.com/emails', {
				method: 'POST',
				headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({
					from: FROM(),
					to: [email.to],
					subject: email.subject,
					text: email.text,
					...(email.replyTo ? { reply_to: email.replyTo } : {})
				})
			});
			if (!res.ok) {
				const error = `Resend answered ${res.status}`;
				console.error(`[email] ${error}: ${await res.text()}`);
				log('unsent');
				return { outcome: 'failed', error };
			}
			return { outcome: 'sent' };
		}
		log('dev');
		return { outcome: 'logged' };
	} catch (err) {
		console.error('[email] send error', err);
		log('unsent');
		return { outcome: 'failed', error: err instanceof Error ? err.message.slice(0, 300) : 'unknown error' };
	}
}

export async function notifyNewRequest(r: QuoteRequest, origin: string, manageToken: string): Promise<void> {
	await send(customerConfirmation(r, origin, manageToken));
	if (env.OWNER_EMAIL) await send(toOwner(ownerAlert(r, origin, env.OWNER_EMAIL)));
}

/**
 * Tells the customer and the owner when a booking is rescheduled or cancelled from the customer's link. The owner
 * isn't told about changes to requests still awaiting the customer's confirmation.
 */
export async function notifyCustomerChange(
	r: QuoteRequest,
	origin: string,
	change: 'rescheduled' | 'cancelled',
	{ tellOwner = true } = {}
): Promise<void> {
	for (const email of changeEmails(r, origin, change, tellOwner ? env.OWNER_EMAIL : undefined)) {
		await send(isOwner(email) ? toOwner(email) : email);
	}
}

/** An AI agent asked for a visit: ask the customer to confirm it, and give the owner a heads-up. */
export async function notifyAgentRequest(r: QuoteRequest, origin: string, confirmToken: string, manageToken: string): Promise<void> {
	await send(agentRequestCheck(r, origin, confirmToken, manageToken));
	if (env.OWNER_EMAIL) await send(toOwner(ownerAgentPending(r, origin, env.OWNER_EMAIL)));
}

/** An AI assistant's app asked to act for this address: email it the approval link (oauth.ts). */
export async function notifyAgentSignIn(to: string, link: string, app: string, host: string): Promise<void> {
	// Straight to `deliver`: a failure here is not a lost booking, and the owner needn't hear of every mistyped address.
	await deliver(agentSignIn(to, link, app, host, APPROVAL_MINUTES));
}

/** The customer confirmed an agent's request: now the owner hears about it, as for any new request. */
export async function notifyOwnerOfRequest(r: QuoteRequest, origin: string): Promise<void> {
	if (env.OWNER_EMAIL) await send(toOwner(ownerAlert(r, origin, env.OWNER_EMAIL)));
}

/** The customer said an agent's request wasn't theirs. */
export async function notifyOwnerOfDecline(r: QuoteRequest, origin: string): Promise<void> {
	if (env.OWNER_EMAIL) await send(toOwner(ownerAgentDeclined(r, origin, env.OWNER_EMAIL)));
}

/**
 * A test email to the owner's own address, through the same sending as booking alerts (never to anyone else).
 * Returns what happened, for /admin/api/test-email.
 */
export async function sendOwnerTest(origin: string, by: string) {
	const sentAt = new Date().toISOString();
	const id = `${sentAt.slice(0, 19).replace(/[-:T]/g, '')}-${Math.random().toString(36).slice(2, 6)}`;
	if (!env.OWNER_EMAIL) return { id, to: null, subject: null, sent_at: sentAt, outcome: 'failed' as const, error: 'OWNER_EMAIL is not set' };
	const email = toOwner(ownerTestEmail(id, origin, env.OWNER_EMAIL, by, sentAt));
	const result = await deliver(email);
	console.log(JSON.stringify({ severity: 'NOTICE', message: `test email ${id}: ${result.outcome}`, component: 'email-test', id, by, ...result }));
	return { id, to: email.to, subject: email.subject, sent_at: sentAt, ...result };
}

/** Someone tried the agent sign-in or tried to get around the chat's rules, a first today (security-events.ts). */
export async function notifyOwnerOfSecurityEvent(what: string, detail: string, when: Date): Promise<void> {
	if (env.OWNER_EMAIL) await deliver(toOwner(ownerSecurityEvent(what, detail, env.OWNER_EMAIL, when)));
}

/** A usage limit was reached for the first time today (alerts.ts): tell the owner. */
export async function notifyOwnerOfLimit(limit: { name: string; limit: string; setting: string }, detail: string, when: Date): Promise<void> {
	if (env.OWNER_EMAIL) await deliver(toOwner(ownerLimitReached(limit, detail, env.OWNER_EMAIL, when)));
}


/**
 * A contact-form message, to the owner (OWNER_EMAIL; the site's contact address if that isn't set). The outcome is
 * returned so the page never says "sent" when it wasn't. Nothing is saved: the email is the only copy.
 */
export async function sendContactMessage(m: { name: string; email: string; message: string }, origin: string): Promise<SendOutcome> {
	return deliver(toOwner(ownerContactMessage(m, env.OWNER_EMAIL || business.contactEmail, origin)));
}
