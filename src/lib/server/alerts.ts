import * as env from '$app/env/private';
import { agents, assistant, contactForm, opsDemo } from '#lib/config.ts';
import { notifyOwnerOfLimit } from './email.ts';
import { db } from './store.ts';

// Email the owner when a usage limit is reached (Eire, 2026-12-03: "i want an email alert if any limit is reached";
// the same design as wedocompute's backend/services/alerts.py, hub docs/notifications.md).
//
// Every refusal by a limit writes one JSON log line (`component: "limit-events"`, never the visitor's IP or email).
// The first time each limit is reached on a UTC day, one email goes to OWNER_EMAIL:
// `[LessPane] Limit reached: <which limit>`. Later hits that day are only logged, so a script hammering a limit
// can't flood the inbox. "First today" is a Firestore document per limit and day (shared by every instance), or
// this instance's memory with file storage or if Firestore fails. `limitReached` never throws.

export type LimitKind =
	| 'chat-per-minute'
	| 'chat-daily'
	| 'agents-per-minute'
	| 'open-requests-per-email'
	| 'ops-per-minute'
	| 'ops-visitor-runs'
	| 'ops-visitor-records'
	| 'ops-site-runs'
	| 'ops-run-budget'
	| 'claude-api'
	| 'sign-in-emails'
	| 'contact-per-minute'
	| 'contact-daily';

export type LimitInfo = { name: string; limit: string; setting: string };

/** What each limit is, as set now, and where to change it. */
export function limitInfo(kind: LimitKind): LimitInfo {
	const info: Record<LimitKind, LimitInfo> = {
		'chat-per-minute': {
			name: 'chat assistant, messages per visitor',
			limit: `${assistant.requestsPerMinute} a minute per visitor IP`,
			setting: 'assistant.requestsPerMinute in src/lib/config.ts'
		},
		'chat-daily': {
			name: 'chat assistant, answers per day',
			limit: `${assistant.dailyModelCalls} Gemini calls a day, all instances together`,
			setting: 'assistant.dailyModelCalls in src/lib/config.ts'
		},
		'agents-per-minute': {
			name: 'AI agents (MCP and API), requests per visitor',
			limit: `${agents.requestsPerMinute} a minute per IP`,
			setting: 'agents.requestsPerMinute in src/lib/config.ts'
		},
		'sign-in-emails': {
			name: 'AI agents, sign-in emails from the whole site',
			limit: 'sign-in emails an hour, all addresses together',
			setting: 'SIGN_IN_EMAILS_PER_HOUR_SITE in src/lib/server/oauth-http.ts'
		},
		'contact-per-minute': {
			name: 'contact form, messages per visitor',
			limit: `${contactForm.perMinute} a minute per visitor IP`,
			setting: 'contactForm.perMinute in src/lib/config.ts'
		},
		'contact-daily': {
			name: 'contact form, messages per day',
			limit: `${contactForm.perDay} messages a day, all visitors together`,
			setting: 'contactForm.perDay in src/lib/config.ts'
		},
		'open-requests-per-email': {
			name: 'AI agents, open requests per customer email',
			limit: `${agents.openRequestsPerEmail} open requests per email address`,
			setting: 'agents.openRequestsPerEmail in src/lib/config.ts'
		},
		'ops-per-minute': {
			name: 'operations demo, requests per visitor',
			limit: `${opsDemo.requestsPerMinute} a minute per visitor IP`,
			setting: 'opsDemo.requestsPerMinute in src/lib/config.ts'
		},
		'ops-visitor-runs': {
			name: 'operations demo, assistant runs per visitor',
			limit: `${opsDemo.runsPerVisitor} runs a day per visitor IP`,
			setting: 'opsDemo.runsPerVisitor in src/lib/config.ts'
		},
		'ops-visitor-records': {
			name: 'operations demo, generated records per visitor',
			limit: `${opsDemo.recordsPerVisitor} records a day per visitor IP`,
			setting: 'opsDemo.recordsPerVisitor in src/lib/config.ts'
		},
		'ops-site-runs': {
			name: 'operations demo, assistant runs for the whole site',
			limit: `${opsDemo.runsPerDay} runs a day across all visitors`,
			setting: 'opsDemo.runsPerDay in src/lib/config.ts'
		},
		'ops-run-budget': {
			name: "operations demo, one run's budget",
			limit: `${opsDemo.maxSteps} model calls or ${opsDemo.runSeconds} seconds per run`,
			setting: 'opsDemo.maxSteps, opsDemo.runSeconds in src/lib/config.ts'
		},
		'claude-api': {
			name: 'Claude API (rate limit or spend limit)',
			limit: "set by Anthropic: the organization's rate limits and the Console spend limit",
			setting: 'the Anthropic Console (Settings > Limits, Billing)'
		}
	};
	return info[kind];
}

const seen = new Set<string>();

function firstInMemory(key: string): boolean {
	if (seen.has(key)) return false;
	seen.add(key);
	return true;
}

/** True the first time `kind` happens today (UTC), across every instance when Firestore is on. Also security-events.ts. */
export async function firstToday(kind: string, day: string): Promise<boolean> {
	const key = `${day}_${kind}`;
	if (env.STORAGE !== 'firestore') return firstInMemory(key);
	try {
		const expires = new Date(Date.now() + 2 * 86_400_000);
		await (await db()).collection('limit_alerts').doc(key).create({ kind, day, expires_at: expires });
		return true;
	} catch (e) {
		// ALREADY_EXISTS (gRPC code 6) means another request got there first today.
		if ((e as { code?: number }).code === 6) return false;
		console.error('[alerts] Firestore failed; deduplicating in memory', e);
		return firstInMemory(key);
	}
}

/** Logs a refusal by the limit `kind` and, the first time today, emails the owner. Never throws. */
export async function limitReached(kind: LimitKind, detail = ''): Promise<void> {
	try {
		const now = new Date();
		const first = await firstToday(kind, now.toISOString().slice(0, 10));
		console.log(
			JSON.stringify({
				severity: 'WARNING',
				message: `limit reached: ${kind}`,
				component: 'limit-events',
				kind,
				first_today: first,
				...(detail && { detail: detail.slice(0, 300) })
			})
		);
		if (first) await notifyOwnerOfLimit(limitInfo(kind), detail, now);
	} catch (e) {
		console.error(`[alerts] could not alert for ${kind}`, e);
	}
}

/** For tests: forget which limits were already reached today. */
export const resetAlertsForTests = () => seen.clear();
