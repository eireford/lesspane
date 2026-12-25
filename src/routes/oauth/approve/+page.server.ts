import { fail } from '@sveltejs/kit';
import { business } from '#lib/config.ts';
import { ACCESS_SECONDS, BROWSER_COOKIE, approve, deny, readApproval, sameBrowser } from '#lib/server/oauth.ts';
import { spend } from '#lib/server/oauth-http.ts';
import type { Actions, PageServerLoad } from './$types';

// The link from the sign-in email. Opening it changes nothing (email scanners open links); Allow and No are
// buttons that post, and each link works once. The answer is handed back to the page as an address to go to,
// rather than a redirect from the form: the site's content security policy (form-action 'self') stops a form
// from landing on another site, and that rule is worth more than a tidier hop.

const ELSEWHERE =
	'Open this link in the browser where you typed your email address. It only works there, so nobody else can ask on your behalf. If you didn’t ask your assistant to connect, you can ignore the email.';
const GONE = 'This link has expired or was already used. Go back to your assistant and connect again.';

export const load: PageServerLoad = ({ url, cookies, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
	const t = url.searchParams.get('t') ?? '';
	const pending = readApproval(t);
	if (!pending) return { problem: GONE };
	if (!sameBrowser(pending, cookies.get(BROWSER_COOKIE))) return { problem: ELSEWHERE, elsewhere: true };
	return { t, ask: { email: pending.email, app: pending.clientName, host: pending.redirectHost, hours: ACCESS_SECONDS / 3600 }, demo: business.showcase.enabled };
};

async function answer(url: URL, browser: string | undefined, allow: boolean) {
	const pending = readApproval(url.searchParams.get('t') ?? '');
	if (!pending) return fail(400, { message: GONE });
	// Checked before the link is spent, so a stranger can't use it up either.
	if (!sameBrowser(pending, browser)) return fail(403, { message: ELSEWHERE });
	if (!(await spend('approval', pending.id))) return fail(400, { message: GONE });
	console.log(JSON.stringify({ severity: 'NOTICE', message: `agent sign-in ${allow ? 'allowed' : 'refused'} by the customer`, component: 'agent-identity', outcome: allow ? 'allowed' : 'refused', client: pending.clientName, redirect_host: pending.redirectHost }));
	return { go: allow ? approve(pending) : deny(pending), allowed: allow };
}

export const actions: Actions = {
	allow: ({ url, cookies }) => answer(url, cookies.get(BROWSER_COOKIE), true),
	deny: ({ url, cookies }) => answer(url, cookies.get(BROWSER_COOKIE), false)
};
