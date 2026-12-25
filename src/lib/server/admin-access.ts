import type { QuoteRequest } from './store.ts';

// Who may use /admin, and what each kind of user may do there. The rules live here, in one small module with no
// framework imports, so they can be read in one sitting and tested directly (admin-access.test.ts).
//
// Three kinds of principal:
//   owner  a person listed in ADMIN_EMAILS, signed in with Google (or, locally, with ADMIN_PASSWORD). May do anything.
//   agent  a Google service account listed in ADMIN_AGENTS, proving itself with a Google-signed ID token (see
//          agent-token.ts and docs/agent-admin.md). Read-only, plus starting the screenshot test and sending a test
//          email to the owner, and it sees customers' contact details masked.
//   crew   a person listed in CREW_EMAILS, signed in with Google. Never in /admin: only /crew, which shows today's
//          and tomorrow's confirmed visits (crewView below: everything needed on the job, nothing else) and lets them mark one done.

export type AdminKind = 'owner' | 'agent' | 'crew';
export type Principal = { kind: AdminKind; email: string };

/** A comma-separated list of addresses, trimmed and lower-cased; empty entries dropped. */
export function emailList(value: string | undefined): string[] {
	return (value ?? '')
		.split(',')
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
}

/**
 * The principal for an address, or null if it isn't allowed in. An address listed as an agent is always an agent,
 * even if someone also lists it as an owner: being in the agent list can only ever narrow access. An owner who is
 * also listed as crew stays an owner (owners can open /crew anyway).
 */
export function principalFor(email: string, owners: string | undefined, agents: string | undefined, crew?: string): Principal | null {
	const e = email.trim().toLowerCase();
	if (emailList(agents).includes(e)) return { kind: 'agent', email: e };
	if (emailList(owners).includes(e)) return { kind: 'owner', email: e };
	if (emailList(crew).includes(e)) return { kind: 'crew', email: e };
	return null;
}

/** Who may open /crew: the crew and the owner. Agents never: the crew page shows addresses unmasked. */
export const mayUseCrewPage = (who: Principal | null): who is Principal => !!who && who.kind !== 'agent';

/**
 * What the crew sees of a visit: everything pertinent to the job (Eire, 2026-12-22: don't hide data from the crew
 * if it's pertinent). Who and where, how to reach them, what the job is, what to collect, and the customer's notes.
 * Left out is only what the job doesn't need: the email address (the office's channel), how the booking was made,
 * and the hashes of the customer's private links. It is built by picking fields, so a field added to a request
 * later stays out until someone decides the crew needs it and lists it here.
 */
export type CrewVisit = Pick<
	QuoteRequest,
	| 'id'
	| 'preferred_date'
	| 'preferred_window'
	| 'name'
	| 'phone'
	| 'address'
	| 'zip'
	| 'stories'
	| 'window_count'
	| 'service_type'
	| 'add_ons'
	| 'quoted_price'
	| 'notes'
> & { status: 'confirmed' | 'done' };

export function crewView(r: QuoteRequest): CrewVisit {
	return {
		id: r.id,
		preferred_date: r.preferred_date,
		preferred_window: r.preferred_window,
		name: r.name,
		phone: r.phone,
		address: r.address,
		zip: r.zip,
		stories: r.stories,
		window_count: r.window_count,
		service_type: r.service_type,
		add_ons: r.add_ons,
		quoted_price: r.quoted_price,
		notes: r.notes,
		status: r.status === 'done' ? 'done' : 'confirmed'
	};
}

/**
 * The crew's list: confirmed and finished visits for `today` and the day after, mornings first. With `since`, also
 * the confirmed visits from that day up to yesterday that nobody marked done, so a missed tap can still be made.
 */
export function crewVisits(requests: QuoteRequest[], today: string, tomorrow: string, since?: string): CrewVisit[] {
	return requests
		.filter(
			(r) =>
				((r.status === 'confirmed' || r.status === 'done') && (r.preferred_date === today || r.preferred_date === tomorrow)) ||
				(!!since && r.status === 'confirmed' && r.preferred_date >= since && r.preferred_date < today)
		)
		.sort(
			(a, b) =>
				a.preferred_date.localeCompare(b.preferred_date) ||
				Number(a.preferred_window === 'afternoon') - Number(b.preferred_window === 'afternoon') ||
				a.created_at.localeCompare(b.created_at)
		)
		.map(crewView);
}

/** Whether the crew may mark this visit done: it is confirmed, and its day has come. */
export const crewMayFinish = (r: QuoteRequest | null, today: string): r is QuoteRequest =>
	!!r && r.status === 'confirmed' && r.preferred_date <= today;

/** What an agent may do: everything else under /admin is refused with 403. Listed for people in `/admin/api/whoami`. */
export const AGENT_RULES: readonly { method: string; path: RegExp; label: string; what: string }[] = [
	{ method: 'GET', path: /^\/admin(\/.*)?$/, label: 'GET /admin/**', what: 'read the owner pages and /admin/api, with customers’ contact details masked' },
	{ method: 'HEAD', path: /^\/admin(\/.*)?$/, label: 'HEAD /admin/**', what: 'the same, headers only' },
	{ method: 'POST', path: /^\/admin\/tests\/run$/, label: 'POST /admin/tests/run', what: 'start the screenshot test' },
	{ method: 'POST', path: /^\/admin\/api\/test-email$/, label: 'POST /admin/api/test-email', what: 'send a TEST email to the owner’s own address' }
];

/** Whether an agent may make this request. Form actions (`POST /admin?/status`) never match, so bookings stay the owner's. */
export function agentMay(method: string, pathname: string): boolean {
	const m = method.toUpperCase();
	return AGENT_RULES.some((r) => r.method === m && r.path.test(pathname));
}

/** The token from an `Authorization: Bearer <token>` header (RFC 6750), or null. Only JWT characters are accepted. */
export function bearerToken(header: string | null): string | null {
	const match = /^Bearer[ ]+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(header?.trim() ?? '');
	return match ? match[1] : null;
}

/** Whether a header claims to carry a bearer token at all (valid or not), so a bad one is refused, never ignored. */
export const claimsBearer = (header: string | null) => /^bearer\b/i.test(header?.trim() ?? '');

/**
 * The RFC 6750 `WWW-Authenticate` challenge. Header values must be plain ASCII and the description sits inside
 * quotes, so curly quotes become straight ones and anything else outside printable ASCII, or a quote or backslash,
 * is dropped. The JSON body keeps the original wording.
 */
export function wwwAuthenticate(error: 'invalid_token' | 'insufficient_scope', description: string): string {
	const plain = description
		.replace(/[‘’]/g, "'")
		.replace(/[“”]/g, '')
		.replace(/[^\x20-\x7e]|["\\]/g, '');
	return `Bearer realm="LessPane admin", error="${error}", error_description="${plain}"`;
}

// Agents see what the owner sees, minus who the customer is. A request's notes are free text, so they may hold
// anything; they're hidden whole. The secrets' hashes are no use to anyone reading, so they're dropped.
const mask = {
	name: (s: string) => (s ? `${[...s.trim()][0] ?? ''}…` : ''),
	email: (s: string) => {
		const at = s.lastIndexOf('@');
		return at > 0 ? `${s[0]}…@${s.slice(at + 1)}` : s ? '…' : '';
	},
	phone: (s: string) => {
		const digits = s.replace(/\D/g, '');
		return digits ? `…${digits.slice(-2)}` : '';
	},
	address: (s: string) => (s ? '(hidden)' : ''),
	notes: (s: string) => (s ? `(hidden, ${[...s].length} characters)` : '')
};

/** A copy of a request that's safe to show an agent: contact details masked, notes hidden, secret hashes dropped. */
export function maskForAgent<T extends QuoteRequest>(r: T): T {
	const { manage_hash: _m, confirm_hash: _c, quote_hash: _q, idempotency_key: _i, ...rest } = r;
	return {
		...rest,
		name: mask.name(r.name),
		email: mask.email(r.email),
		phone: mask.phone(r.phone),
		address: mask.address(r.address),
		notes: mask.notes(r.notes),
		// A crew member's sign-in address is a person's too.
		...(r.done_by && r.done_by !== 'owner' && { done_by: mask.email(r.done_by) }),
		// The history names people by their sign-in address; an AI agent's own name for itself is not a person's.
		...(r.history && { history: r.history.map((h) => (h.who && h.by !== 'agent' ? { ...h, who: mask.email(h.who) } : h)) })
	} as T;
}

/** One structured line per agent request (and per refusal), which Cloud Logging reads as JSON. Never the token. */
export function auditLine(entry: {
	outcome: 'allowed' | 'refused';
	method: string;
	path: string;
	email?: string;
	reason?: string;
	status?: number;
}): string {
	return JSON.stringify({
		severity: entry.outcome === 'allowed' ? 'NOTICE' : 'WARNING',
		message: `admin agent ${entry.outcome}: ${entry.method} ${entry.path}${entry.email ? ` by ${entry.email}` : ''}`,
		component: 'admin-access',
		...entry
	});
}
