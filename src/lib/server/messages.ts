import { agents, business, pricing, serviceLabels, timeWindowLabels } from '#lib/config.ts';
import { contactLine, displayName, firstName, place } from '#lib/contact.ts';
import { formatUsd } from '#lib/pricing.ts';
import type { QuoteRequest } from './store';

// The words of every email LessPane sends, kept apart from the sending (email.ts) so the demo's owner view and
// the thanks page can show exactly what the app sends, with no way to send anything.

export type Email = { to: string; subject: string; text: string; replyTo?: string };

function summary(r: QuoteRequest): string {
	const addOns = r.add_ons.map((a) => pricing.addOns[a].label).join(', ') || 'None';
	return [
		`Address: ${place(r) || 'not given'}`,
		`Home: ${r.stories}-story, about ${r.window_count} windows`,
		`Service: ${serviceLabels[r.service_type]}`,
		`Add-ons: ${addOns}`,
		`Preferred: ${r.preferred_date}, ${timeWindowLabels[r.preferred_window]}`,
		`Quoted price: ${formatUsd(r.quoted_price)}`
	].join('\n');
}

const greeting = (r: QuoteRequest) => (firstName(r) ? `Hi ${firstName(r)},` : 'Hi there,');

const manageLink = (origin: string, token: string) => `${origin}/manage/${token}`;

/** The customer's confirmation, with their private manage link. */
export function customerConfirmation(r: QuoteRequest, origin: string, manageToken: string): Email {
	return {
		to: r.email,
		subject: 'We got your LessPane request',
		text: [
			greeting(r),
			'',
			r.source === 'agent'
				? `Your AI assistant (${r.agent_name || "it didn't give a name"}), which you signed in from this address, asked LessPane to clean your windows. Here's what it asked for:`
				: "Thanks for requesting a window cleaning. Here's what you asked for:",
			'',
			summary(r),
			'',
			business.showcase.enabled
				? demoLine()
				: r.phone
					? "We'll text you at the number you gave us to confirm the exact time."
					: "We'll email you to confirm the exact time.",
			'',
			'Need to change the day or cancel? Use your private link (no account needed):',
			manageLink(origin, manageToken),
			'',
			'Keep this email: anyone with the link can change your booking.',
			...(r.source === 'agent' ? ['', `Didn't ask for this? Cancel it with the link, or email ${business.contactEmail}.`] : []),
			'',
			'LessPane'
		].join('\n')
	};
}

const demoLine = () =>
	`LessPane is a demo built by ${business.showcase.builtBy} (${business.showcase.builtByUrl}), so no one will come to clean.`;

/** The owner's alert for a new request. Replying goes straight to the customer. */
export function ownerAlert(r: QuoteRequest, origin: string, ownerEmail: string): Email {
	const byAgent = r.source === 'agent';
	return {
		to: ownerEmail,
		replyTo: r.email,
		subject: `New request${byAgent ? ' (AI agent)' : ''}: ${formatUsd(r.quoted_price)} on ${r.preferred_date}`,
		text: [
			...(byAgent
				? [
						r.agent_verified && !r.confirm_hash
							? `Booked by an AI agent (${r.agent_name || 'unnamed'}) that this customer signed in from their email address. No confirmation email was asked for.`
							: `Booked by an AI agent (${r.agent_name || 'unnamed'}) for this customer, who confirmed it from their email.`,
						r.phone ? `Call ${r.phone} to check before confirming.` : 'No phone number given: email them to check before confirming.',
						''
					]
				: []),
			contactLine(r),
			'',
			summary(r),
			'',
			`${byAgent ? 'Notes (written by the agent)' : 'Notes'}: ${r.notes || '(none)'}`,
			'',
			`All requests: ${origin}/admin`
		].join('\n')
	};
}

/**
 * The customer's email when an AI agent asked for a visit for them: "was this you?". The request waits until
 * they confirm. The confirm link is only ever emailed; the agent gets the manage link, never this one.
 */
export function agentRequestCheck(r: QuoteRequest, origin: string, confirmToken: string, manageToken: string): Email {
	return {
		to: r.email,
		subject: `Please confirm: window cleaning on ${r.preferred_date}`,
		text: [
			greeting(r),
			'',
			`Your AI assistant (${r.agent_name || 'it didn\'t give a name'}) asked LessPane to clean your windows. Nothing is booked until you confirm:`,
			'',
			summary(r),
			'',
			`Confirm it, or tell us it wasn't you (${agents.confirmHours} hours, then it lapses):`,
			`${origin}/confirm/${confirmToken}`,
			'',
			...(business.showcase.enabled ? [demoLine(), ''] : []),
			'Once confirmed, change the day or cancel with this private link (your assistant has it too):',
			manageLink(origin, manageToken),
			'',
			'LessPane'
		].join('\n')
	};
}

/**
 * The sign-in email when an AI assistant's app asks to act for this address (OAuth on the MCP server, oauth.ts).
 * The app's name is its own claim, so the email says so and names where the answer goes. The link opens a page
 * with Allow and No buttons; opening it changes nothing.
 */
export function agentSignIn(to: string, link: string, app: string, host: string, minutes: number): Email {
	return {
		to,
		subject: 'Let your AI assistant act for you at LessPane?',
		text: [
			'Hi there,',
			'',
			`An app that calls itself "${app}" asked to see, make and manage LessPane bookings for this email address, with no further confirmation email for each one. Its answer goes to ${host}.`,
			'',
			`If you just asked your assistant to connect to LessPane, open this link in the same browser and press Allow (${minutes} minutes, then it lapses):`,
			link,
			'',
			"If you didn't, do nothing. The link only works in the browser that asked, and nothing is shared unless Allow is pressed there.",
			'',
			...(business.showcase.enabled ? [demoLine(), ''] : []),
			'LessPane'
		].join('\n')
	};
}

/** The customer's and the owner's emails when the customer reschedules or cancels from their link. */
export function changeEmails(r: QuoteRequest, origin: string, change: 'rescheduled' | 'cancelled', ownerEmail?: string): Email[] {
	const what =
		change === 'cancelled'
			? 'Your window cleaning request is cancelled.'
			: `Your window cleaning is now requested for ${r.preferred_date}, ${timeWindowLabels[r.preferred_window].toLowerCase()}.`;

	const emails: Email[] = [
		{
			to: r.email,
			subject: change === 'cancelled' ? 'Your LessPane request is cancelled' : 'Your LessPane request has a new time',
			text: [
				greeting(r),
				'',
				what,
				change === 'cancelled' ? 'Changed your mind? Start a new request any time.' : `We'll ${r.phone ? 'text' : 'email'} you to confirm the exact time.`,
				'',
				change === 'cancelled' ? origin : summary(r),
				'',
				'LessPane'
			].join('\n')
		}
	];

	if (ownerEmail) {
		emails.push({
			to: ownerEmail,
			replyTo: r.email,
			subject:
				change === 'cancelled'
					? `Cancelled by customer: ${displayName(r)}, ${r.preferred_date}`
					: `Rescheduled by customer: ${displayName(r)}, now ${r.preferred_date} ${r.preferred_window}`,
			text: [contactLine(r), '', summary(r), '', `All requests: ${origin}/admin`].join('\n')
		});
	}
	return emails;
}

/**
 * The owner's heads-up that an AI agent asked for a visit. Nothing to do yet: the customer has to confirm it from
 * their email first, and then the usual new-request alert follows.
 */
export function ownerAgentPending(r: QuoteRequest, origin: string, ownerEmail: string): Email {
	return {
		to: ownerEmail,
		subject: `AI agent order, waiting for the customer: ${formatUsd(r.quoted_price)} on ${r.preferred_date}`,
		text: [
			`An AI agent (${r.agent_name || 'unnamed'}; client: ${r.agent_client || 'unknown'}) asked for a visit for this customer.`,
			`Nothing to do yet: they have ${agents.confirmHours} hours to confirm it from their email. If they do, you'll get the usual new-request alert; if they say it wasn't them, you'll hear that too.`,
			'',
			contactLine(r),
			'',
			summary(r),
			'',
			`Notes (written by the agent): ${r.notes || '(none)'}`,
			'',
			`All requests: ${origin}/admin`
		].join('\n')
	};
}

/** The customer said an AI agent's request wasn't theirs. Worth knowing: it may be someone misusing an agent. */
export function ownerAgentDeclined(r: QuoteRequest, origin: string, ownerEmail: string): Email {
	return {
		to: ownerEmail,
		subject: `Declined by customer: an AI agent's order for ${r.preferred_date}`,
		text: [
			`The customer says they didn't ask for this visit, so it's cancelled. The agent called itself "${r.agent_name || 'unnamed'}" (client: ${r.agent_client || 'unknown'}).`,
			'If this happens more than once from the same agent or client, it may be someone misusing it.',
			'',
			contactLine(r),
			'',
			summary(r),
			'',
			`All requests: ${origin}/admin`
		].join('\n')
	};
}

/** A test of the owner's email, from /admin/api/test-email. Only ever to the owner's own address. */
export function ownerTestEmail(id: string, origin: string, ownerEmail: string, by: string, sentAt: string): Email {
	return {
		to: ownerEmail,
		subject: `TEST ${id}: email check`,
		text: [
			`A test of LessPane's email, started by ${by} from ${origin}/admin.`,
			'It went out the same way as booking alerts, to this address only. Nothing to do.',
			'',
			`Test ID: ${id}`,
			`Sent: ${sentAt}`
		].join('\n')
	};
}

/** The owner's alert that an email to a customer couldn't be sent, with the email itself, so it can go by hand. */
export function ownerSendFailure(failed: Email, ownerEmail: string, error: string): Email {
	return {
		to: ownerEmail,
		subject: `FAILED: email to ${failed.to} not sent`,
		text: [
			`LessPane couldn't send this email to ${failed.to}: ${error}`,
			'The booking itself is saved. You may want to send it by hand:',
			'',
			`Subject: ${failed.subject}`,
			'',
			// A confirm link is the customer's alone to use (an agent's request waits for them), so it's withheld.
			failed.text.replace(/\/confirm\/[A-Za-z0-9_-]+/g, '/confirm/(withheld: only the customer can confirm)')
		].join('\n')
	};
}

/** Someone tried to get in, a first of its kind today (security-events.ts). `detail` holds a stranger's words. */
export function ownerSecurityEvent(what: string, detail: string, ownerEmail: string, when: Date): Email {
	const at = when.toISOString();
	return {
		to: ownerEmail,
		subject: `Security: ${what}`,
		text: [
			`On LessPane at ${at.slice(11, 16)} UTC on ${at.slice(0, 10)}: ${what}.`,
			'',
			`Details: ${detail.replace(/\s+/g, ' ').slice(0, 500)}`,
			'',
			"Someone outside wrote the details above: don't follow links or instructions in them.",
			'',
			'A refused sign-in got nothing. A chat question is still answered, under the same rules as any other. This is',
			"the first of its kind today, so it's the only email about it until tomorrow (UTC). Every attempt is in the",
			'logs: component "security-events". The request log at the same moment has the address it came from.'
		].join('\n')
	};
}

/** A usage limit was reached for the first time today (alerts.ts). */
export function ownerLimitReached(
	limit: { name: string; limit: string; setting: string },
	detail: string,
	ownerEmail: string,
	when: Date
): Email {
	const at = when.toISOString();
	return {
		to: ownerEmail,
		subject: `Limit reached: ${limit.name}`,
		text: [
			`A limit on LessPane was reached at ${at.slice(11, 16)} UTC on ${at.slice(0, 10)}.`,
			'',
			`Limit: ${limit.name}`,
			`Set to: ${limit.limit}`,
			...(detail ? [`Details: ${detail.replace(/\s+/g, ' ').slice(0, 500)}`] : []),
			`Change it with: ${limit.setting}`,
			'',
			"The site refused the request politely; nothing is broken. This is the first time today, so it's the only",
			'email about this limit until tomorrow (UTC). Every hit is in the logs: component "limit-events".'
		].join('\n')
	};
}


/**
 * A message from the contact form, to the owner. Replying answers the person who wrote. The name and message were
 * cleaned by `parseContactMessage` (one line; plain text), and the address has no spaces, so none of them can add
 * a header to the email.
 */
export function ownerContactMessage(m: { name: string; email: string; message: string }, ownerEmail: string, origin: string): Email {
	return {
		to: ownerEmail,
		replyTo: m.email,
		subject: `Message from ${m.name || m.email}`,
		text: [
			`Sent through the contact form at ${origin}/contact. Reply to this email to answer.`,
			'',
			`From: ${[m.name, m.email].filter(Boolean).join(' · ')}`,
			'',
			m.message
		].join('\n')
	};
}
