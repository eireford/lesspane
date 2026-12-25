import { fail } from '@sveltejs/kit';
import { business } from '#lib/config.ts';
import { allowAgentRequest } from '#lib/server/agent-api.ts';
import { notifyAgentSignIn } from '#lib/server/email.ts';
import { APPROVAL_MINUTES, BROWSER_COOKIE, OAuthError, approvalToken, newBrowserKey, readAuthRequest } from '#lib/server/oauth.ts';
import { allowSignInEmail } from '#lib/server/oauth-http.ts';
import type { Actions, PageServerLoad } from './$types';

// Where an AI assistant's app sends its person to prove which email address it acts for. There are no accounts and
// no passwords: the person types their email, and LessPane emails that address a link (/oauth/approve). So what
// gets proven is control of the inbox, the same thing every booking on the site already rests on.

/** The request as the page shows it, or the reason it can't go ahead. A bad request never redirects anywhere. */
function read(url: URL) {
	try {
		const r = readAuthRequest(url.searchParams, url.origin);
		return { ok: true as const, request: r };
	} catch (e) {
		if (e instanceof OAuthError) return { ok: false as const, problem: e.message };
		throw e;
	}
}

export const load: PageServerLoad = ({ url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' });
	const r = read(url);
	if (!r.ok) return { problem: r.problem };
	return { app: { name: r.request.clientName, host: r.request.redirectHost }, minutes: APPROVAL_MINUTES, demo: business.showcase.enabled };
};

export const actions: Actions = {
	default: async ({ request, url, cookies, getClientAddress }) => {
		const r = read(url);
		if (!r.ok) return fail(400, { message: r.problem, email: '' });
		const email = String((await request.formData()).get('email') ?? '').trim().toLowerCase();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return fail(400, { message: 'Enter a valid email address.', email });
		if (!(await allowAgentRequest(request, getClientAddress))) return fail(429, { message: 'Too many tries. Wait a minute and try again.', email });
		// Past its share for the hour, say the same thing and send nothing: the page must not tell a stranger whether
		// an address has been asked about before.
		// The link will only work in this browser (oauth.ts, approvalToken): a stranger who types someone else's
		// address gets nothing even if that person presses Allow.
		const browser = cookies.get(BROWSER_COOKIE) ?? newBrowserKey();
		cookies.set(BROWSER_COOKIE, browser, { path: '/oauth', httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', maxAge: APPROVAL_MINUTES * 60 });
		if (await allowSignInEmail(email)) {
			await notifyAgentSignIn(email, `${url.origin}/oauth/approve?t=${encodeURIComponent(approvalToken(r.request, email, browser))}`, r.request.clientName, r.request.redirectHost);
		}
		return { sent: email };
	}
};
