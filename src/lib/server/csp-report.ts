// Content-Security-Policy violation reports (POST /csp-report, named by report-uri in vite.config.ts).
// Browsers send one of two shapes: report-uri's {"csp-report": {...}} (application/csp-report), or the Reporting
// API's [{type: "csp-violation", body: {...}}] (application/reports+json). Each violation becomes one log line with
// component "csp-reports", which the daily digest counts (wedocompute-com backend/jobs/digest.py). The same rules are
// in wedocompute-com (frontend/src/lib/csp-report.ts) and eireford-com (CspReportController).
//
// What is logged is kept small and free of secrets: the page's path with token-like segments masked and no query,
// the directive, and only the origin (or keyword) of what was blocked. Reports caused by browser extensions are
// dropped: they are about the visitor's browser, not the site.

export const MAX_BODY_BYTES = 16_384;
export const MAX_PER_MINUTE = 60;

export type CspViolation = { page: string; directive: string; blocked: string };

const EXTENSION = /^(chrome|moz|safari|safari-web|ms-browser)-extension:/i;
const KEYWORDS = new Set(['inline', 'eval', 'wasm-eval', 'data', 'blob', 'trusted-types-policy', 'trusted-types-sink']);
// A private link's token: 16+ URL-safe characters (lesspane's confirm tokens have a dot) that aren't a lowercase
// slug like "prototype-rescue". Random tokens all but always have a capital or a digit.
const TOKEN_SEGMENT = /^[A-Za-z0-9_.-]{16,}$/;
const SLUG = /^[a-z]+(-[a-z]+)*$/;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** The page's path, without query or fragment, with long token-like segments masked (private links). */
export function pageOf(documentUri: string): string {
	try {
		const path = new URL(documentUri).pathname;
		return path
			.split('/')
			.map((seg) => (TOKEN_SEGMENT.test(seg) && !SLUG.test(seg) ? ':token' : seg))
			.join('/');
	} catch {
		return '?';
	}
}

/** What was blocked: a keyword (inline, eval, data, …), the origin of a URL, or just the scheme of anything else. */
export function blockedOf(blockedUri: string): string {
	const b = blockedUri.trim();
	if (!b) return 'inline';
	if (KEYWORDS.has(b.toLowerCase())) return b.toLowerCase();
	try {
		const u = new URL(b);
		return /^(https?|wss?):$/.test(u.protocol) ? u.origin : u.protocol;
	} catch {
		return '?';
	}
}

function violation(r: Record<string, unknown>): CspViolation | null {
	// report-uri uses dashed names; the Reporting API uses camelCase.
	const blocked = text(r['blocked-uri'] ?? r.blockedURL);
	const source = text(r['source-file'] ?? r.sourceFile);
	if (EXTENSION.test(blocked) || EXTENSION.test(source)) return null;
	const directive = text(r['effective-directive'] ?? r.effectiveDirective) || text(r['violated-directive']).split(' ')[0];
	return { page: pageOf(text(r['document-uri'] ?? r.documentURL)), directive: directive || '?', blocked: blockedOf(blocked) };
}

/** Every violation in a report body, in either format; anything unreadable gives none. */
export function parseCspReports(body: string): CspViolation[] {
	if (!body || body.length > MAX_BODY_BYTES) return [];
	let data: unknown;
	try {
		data = JSON.parse(body);
	} catch {
		return [];
	}
	const raw: unknown[] = Array.isArray(data)
		? data.filter((r) => r && typeof r === 'object' && (r as { type?: unknown }).type === 'csp-violation').map((r) => (r as { body?: unknown }).body)
		: [(data as { 'csp-report'?: unknown } | null)?.['csp-report']];
	return raw
		.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
		.map(violation)
		.filter((v): v is CspViolation => v !== null)
		.slice(0, 10);
}

/** At most MAX_PER_MINUTE log lines a minute from one instance, so a flood can't fill the logs. */
export function makeLimiter(perMinute = MAX_PER_MINUTE, now: () => number = Date.now) {
	let minute = -1;
	let used = 0;
	return () => {
		const m = Math.floor(now() / 60_000);
		if (m !== minute) {
			minute = m;
			used = 0;
		}
		return used++ < perMinute;
	};
}
