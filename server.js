// The production entry (Dockerfile CMD, `npm start`): SvelteKit's own Node server, plus one adjustment made
// before it sees a request.
//
// SvelteKit refuses a form POST whose Origin isn't this site's, before any route or hook runs. That protects every
// form on the site and stays on. The OAuth token endpoint (/oauth/token) is the one place where a form POST from
// elsewhere is the standard, required way in: MCP clients send `application/x-www-form-urlencoded` from their own
// servers or pages. It uses no cookies and trusts nothing but the code and PKCE verifier in the body, so there is
// nothing for a forged request to ride on. For that one path the content type is relabelled, so the request
// reaches the route, which parses the same body itself (src/routes/oauth/token/+server.ts).
// Loaded by address rather than a plain import, so the type check doesn't wander into the build output.
const { server } = await import(new URL('./build/index.js', import.meta.url).href);

const OAUTH_FORM = 'application/x-oauth-form';

server.prependListener('request', (/** @type {import('node:http').IncomingMessage} */ req) => {
	if (req.method !== 'POST') return;
	const path = (req.url ?? '').split('?')[0];
	if (path !== '/oauth/token') return;
	if (/^application\/x-www-form-urlencoded\b/i.test(req.headers['content-type'] ?? '')) {
		req.headers['content-type'] = OAUTH_FORM;
		// Node keeps the header list twice; the adapter may read either.
		for (let i = 0; i < req.rawHeaders.length; i += 2) {
			if (req.rawHeaders[i].toLowerCase() === 'content-type') req.rawHeaders[i + 1] = OAUTH_FORM;
		}
	}
});
