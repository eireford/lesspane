import { OAuth2Client } from 'google-auth-library';
import { emailList } from './admin-access.ts';

// Checks the ID token an AI agent sends to /admin (docs/agent-admin.md). The agent is a Google service account; a
// person who may act as it gets a token from Google with
//   gcloud auth print-identity-token --impersonate-service-account=<agent> --audiences=<this site> --include-email
// Google signs it, it names this site as its audience, and it lasts an hour. No password or key is ever stored here.
//
// Checks, in order: RS256 header; Google's signature (keys fetched from Google and cached); issuer; audience (this
// site's origin, so a token for staging is refused by production); issue and expiry times (at most an hour and five
// minutes ahead); a verified service-account email that ADMIN_AGENTS lists.

export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
/** Google's ID tokens last an hour; allow the library's five minutes of clock skew on top, and nothing more. */
export const MAX_TOKEN_LIFETIME_SECS = 3600 + 300;
const SERVICE_ACCOUNT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/;

/** A refusal carries `email` only once Google's signature and the claims hold: for the log, never for the caller. */
export type AgentCheck = { ok: true; email: string; subject: string } | { ok: false; reason: string; email?: string };

/** Public keys by key ID, in PEM. Normally Google's; tests pass their own. */
export type Certs = Record<string, string>;

const google = new OAuth2Client();

async function googleCerts(): Promise<Certs> {
	// Cached by the client until Google's Cache-Control says to refetch.
	const { certs } = await google.getFederatedSignonCertsAsync();
	return certs as Certs;
}

function header(token: string): { alg?: string; kid?: string } | null {
	try {
		return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
	} catch {
		return null;
	}
}

export async function verifyAgentToken(
	token: string,
	options: { audience: string | undefined; agents: string | undefined; certs?: Certs }
): Promise<AgentCheck> {
	const audience = options.audience?.trim();
	const allowed = emailList(options.agents);
	if (!audience || allowed.length === 0) return { ok: false, reason: 'agent access is not set up on this site' };

	const head = header(token);
	if (head?.alg !== 'RS256' || !head.kid) return { ok: false, reason: 'not a Google-signed token' };

	let payload;
	try {
		const certs = options.certs ?? (await googleCerts());
		const ticket = await google.verifySignedJwtWithCertsAsync(token, certs, audience, GOOGLE_ISSUERS, MAX_TOKEN_LIFETIME_SECS);
		payload = ticket.getPayload();
	} catch (e) {
		// The library's messages include the whole token; keep it out of logs and responses.
		return { ok: false, reason: describe(e instanceof Error ? e.message : '') };
	}

	const email = payload?.email?.toLowerCase();
	if (!email || payload?.email_verified !== true) return { ok: false, reason: 'token has no verified email (use --include-email)' };
	if (!SERVICE_ACCOUNT.test(email)) return { ok: false, reason: 'only service accounts can be agents', email };
	if (!allowed.includes(email)) return { ok: false, reason: 'service account is not an agent here', email };
	return { ok: true, email, subject: payload?.sub ?? '' };
}

function describe(message: string): string {
	if (message.startsWith('No pem found')) return 'unknown signing key';
	if (message.startsWith('Invalid token signature')) return 'bad signature';
	if (message.startsWith('Wrong recipient')) return 'token is for another site';
	if (message.startsWith('Invalid issuer')) return 'not issued by Google';
	if (message.includes('too far in future')) return 'token lives too long';
	if (message.startsWith('Token used too late')) return 'token expired';
	if (message.startsWith('Token used too early')) return 'token not valid yet';
	if (message.startsWith('No issue time') || message.startsWith('No expiration time')) return 'token is missing its times';
	if (message.includes('Wrong number of segments') || message.includes("Can't parse")) return 'malformed token';
	return 'token check failed';
}
