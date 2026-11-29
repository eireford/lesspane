import type { QuoteRequest } from './store.ts';

// Who may use /admin, and what each kind of user may do there. The rules live here, in one small module with no
// framework imports, so they can be read in one sitting and tested directly (admin-access.test.ts).
//
// Two kinds of principal:
//   owner  a person listed in ADMIN_EMAILS, signed in with Google (or, locally, with ADMIN_PASSWORD). May do anything.
//   agent  a Google service account listed in ADMIN_AGENTS, proving itself with a Google-signed ID token (see
//          agent-token.ts and docs/agent-admin.md). Read-only, plus starting the screenshot test and sending a test
//          email to the owner, and it sees customers' contact details masked.

export type AdminKind = 'owner' | 'agent';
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
 * even if someone also lists it as an owner: being in the agent list can only ever narrow access.
 */
export function principalFor(email: string, owners: string | undefined, agents: string | undefined): Principal | null {
	const e = email.trim().toLowerCase();
	if (emailList(agents).includes(e)) return { kind: 'agent', email: e };
	if (emailList(owners).includes(e)) return { kind: 'owner', email: e };
	return null;
}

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
		notes: mask.notes(r.notes)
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
