import { business } from '#lib/config.ts';

/** How long a served security.txt says it is good for. RFC 9116 asks for less than a year. */
const VALID_DAYS = 180;

/**
 * /.well-known/security.txt (RFC 9116): who to tell about a security problem. `Expires` is counted from the moment
 * it is served, so it can't go stale on a site that is still running.
 */
export function securityTxt(origin: string, now = new Date()): string {
	const expires = new Date(now.getTime() + VALID_DAYS * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
	return [
		`Contact: mailto:${business.contactEmail}`,
		`Expires: ${expires}`,
		'Preferred-Languages: en',
		// What to expect when you report something, in plain words.
		`Policy: ${origin}/trust#reporting`,
		`Canonical: ${origin}/.well-known/security.txt`,
		''
	].join('\n');
}
