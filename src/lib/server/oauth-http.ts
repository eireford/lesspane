import { createHash } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { limitReached } from './alerts.ts';
import { OAuthError, type Spend } from './oauth.ts';
import { opsStore } from './ops/store.ts';

// What the OAuth routes share: answers any client may read, the one thing that is stored, and the limit on sign-in
// emails.

/**
 * These endpoints are public and carry no cookies, so any page may call them (browser-based MCP clients do).
 * `no-store` on everything: registrations and tokens must not be cached.
 */
export const open = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };

export const preflight = () =>
	new Response(null, { status: 204, headers: { ...open, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization, mcp-protocol-version', 'access-control-max-age': '86400' } });

/** An OAuth error as RFC 6749 section 5.2 asks: `{error, error_description}`. */
export const oauthError = (e: OAuthError) => json({ error: e.code, error_description: e.message }, { status: e.status, headers: open });

/**
 * Marks a one-time value used, in the shared counter store (Firestore `ops_usage` on Cloud Run, two-day expiry;
 * memory locally): a counter that may only ever reach 1. The values themselves expire in minutes.
 */
export const spend: Spend = async (kind, id) => (await opsStore().take(`oauth_${kind}_${id}`, 'used', 1, 1))[0];

/** Sign-in emails one address may be sent in an hour: enough to retry, too few to be a nuisance to someone else. */
export const SIGN_IN_EMAILS_PER_HOUR = 3;

/**
 * Sign-in emails the whole site sends in an hour. The per-address limit stops one inbox being pestered; this stops
 * the site being used to send mail to a long list of addresses, three apiece. Far above honest use of a small site.
 */
export const SIGN_IN_EMAILS_PER_HOUR_SITE = 30;

/** Counts one sign-in email to this address; false once it has had its share this hour. The address is hashed. */
export async function allowSignInEmail(email: string, now = Date.now()): Promise<boolean> {
	const hour = new Date(now).toISOString().slice(0, 13);
	const who = createHash('sha256').update(`lesspane-oauth-mail:${email}`).digest('hex').slice(0, 20);
	if (!(await opsStore().take(`${hour}_oauthmail_${who}`, 'sent', 1, SIGN_IN_EMAILS_PER_HOUR))[0]) return false;
	if ((await opsStore().take(`${hour}_oauthmail_site`, 'sent', 1, SIGN_IN_EMAILS_PER_HOUR_SITE))[0]) return true;
	await limitReached('sign-in-emails', `${SIGN_IN_EMAILS_PER_HOUR_SITE} sign-in emails sent this hour`);
	return false;
}
