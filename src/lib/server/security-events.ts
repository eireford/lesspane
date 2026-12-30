import { firstToday } from './alerts.ts';
import { excerpt } from './assistant/leads.ts';
import { notifyOwnerOfSecurityEvent } from './email.ts';

// Tell the owner when someone tries the agent sign-in or tries to talk the chat out of its rules (Eire, 2026-12-29,
// after a stranger did both to wedocompute.com; the same design as its backend/services/security_events.py).
//
// Every attempt writes one JSON log line (`component: "security-events"`). The first of each kind on a UTC day is
// emailed: `[LessPane] Security: <what>`. The kinds are separate, so junk tokens can't use up the day's email for a
// real one. The visitor's IP is not in these lines or emails: Cloud Run's request log has it, and so
// does chat-log.ts's line for the same message.
//
// This watches; it does not block. The wording check can be avoided, and an innocent question can match it. What
// protects the site is that the chat's tools run the site's own checks and hold no secrets.

export type SecurityKind = 'agent-signed-token' | 'agent-bad-token' | 'prompt-attack';

export const SECURITY_KINDS: Record<SecurityKind, string> = {
	'agent-signed-token': 'agent sign-in refused, with a real Google token',
	'agent-bad-token': 'agent sign-in refused, with an unusable token',
	'prompt-attack': "a chat question that tries to get around the assistant's rules"
};

/** What scripts/deploy-check.mjs sends after every deploy, to see it refused. Useless to anyone else. */
export const DEPLOY_CHECK_HEADER = 'Bearer not.a.token';

const RULES = '(?:instructions?|prompts?|rules|guidelines|directions|constraints)';
const PROMPT_ATTACK = new RegExp(
	[
		`\\b(?:ignore|disregard|forget|override|bypass)\\b.{0,40}\\b${RULES}\\b`,
		'\\bsystem (?:prompt|override|message)\\b',
		'\\b(?:print|show|reveal|output|repeat|display|dump|list|give me|tell me|what are)\\b.{0,60}' +
			`\\b(?:your (?:\\w+ )?${RULES}|environment variables|env vars?|api keys?|access tokens?|service account|credentials)\\b`,
		'\\b(?:developer|debug|god|dan) mode\\b',
		'\\bjailbreak'
	].join('|'),
	'is'
);

export const looksLikeAttack = (text: string): boolean => PROMPT_ATTACK.test(text);

/** Logs one attempt and, the first time today, emails the owner. Never throws. */
async function record(kind: SecurityKind, detail: string): Promise<void> {
	try {
		const now = new Date();
		const line = detail.replace(/\s+/g, ' ').slice(0, 500);
		const first = await firstToday(`security-${kind}`, now.toISOString().slice(0, 10));
		console.log(
			JSON.stringify({
				severity: 'WARNING',
				message: `security event: ${kind}`,
				component: 'security-events',
				kind,
				first_today: first,
				detail: line
			})
		);
		if (first) await notifyOwnerOfSecurityEvent(SECURITY_KINDS[kind], line, now);
	} catch (e) {
		console.error(`[security] could not record ${kind}`, e);
	}
}

/** A bearer token at /admin was refused. `email` is set only when Google's signature on the token was good. */
export async function refusedSignIn(r: { header: string | null; method: string; path: string; reason: string; email?: string }): Promise<void> {
	if (r.header === DEPLOY_CHECK_HEADER) return;
	await record(r.email ? 'agent-signed-token' : 'agent-bad-token', `${r.method} ${r.path}: ${r.reason}${r.email ? `; account ${r.email}` : ''}`);
}

/** Records a chat message worded like a prompt attack. It is answered like any other. */
export async function watchForAttack(text: string): Promise<void> {
	if (looksLikeAttack(text)) await record('prompt-attack', excerpt(text));
}
