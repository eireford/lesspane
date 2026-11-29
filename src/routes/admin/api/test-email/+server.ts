import { json } from '@sveltejs/kit';
import { sendOwnerTest } from '#lib/server/email.ts';
import type { RequestHandler } from './$types';

// Sends a "TEST" email to the owner's own address through the same sending as booking alerts, and says how it went.
// Owners and AI agents may use it (#lib/server/admin-access.ts); it can never email anyone else. The agent then
// checks the owner's inbox for the subject (hub docs/notifications.md).
export const POST: RequestHandler = async ({ url, locals }) => {
	const result = await sendOwnerTest(url.origin, locals.admin ?? 'the owner');
	return json(result, { status: result.outcome === 'failed' ? 502 : 200, headers: { 'cache-control': 'no-store' } });
};
