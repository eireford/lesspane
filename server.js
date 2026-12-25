// The production entry (Dockerfile CMD, `npm start`): SvelteKit's own Node server, plus one adjustment made
// before it sees a request.
//
// SvelteKit refuses a POST from another origin when it is a form or has no content type, before any route or hook
// runs. That protects every form on the site and stays on. The doors built for other people's software are the
// exception: an AI agent's app is always "another origin", and
//
//   - POST /api/v1/bookings/<token>/cancel has no body, so most clients send no content type, and
//   - POST /oauth/token is, by the OAuth standard, a form.
//
// Both were answered "403 Cross-site POST form submissions are forbidden". These doors use no cookies and trust
// only what is in the request itself (a booking token, a signed code), so a forged request has nothing to ride
// on. For those paths only, such a request is relabelled with a neutral content type, so it reaches its route,
// which reads the body itself. `npm run smoke:agent -- --book` against the built server covers the first.
const { server } = await import(new URL('./build/index.js', import.meta.url).href);

/** The paths other people's software posts to. None reads a cookie. */
const AGENT_DOORS = /^\/(api\/v1\/|mcp$|oauth\/token$|oauth\/register$)/;
const RELABELLED = 'application/x-agent-request';
const FORM = /^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)\b/i;

server.prependListener('request', (/** @type {import('node:http').IncomingMessage} */ req) => {
	if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method ?? '')) return;
	// Judge the path the router will use, not the one that was typed: "/api/v1/../book" is "/book" to SvelteKit, and
	// must be treated as the site's own form, not as an agent's door.
	let path;
	try {
		path = new URL(req.url ?? '', 'http://x').pathname;
	} catch {
		return;
	}
	if (path.includes('//') || !AGENT_DOORS.test(path)) return;
	const type = req.headers['content-type'];
	if (type && !FORM.test(type)) return;
	req.headers['content-type'] = RELABELLED;
	// Node keeps the header list twice; the adapter may read either.
	let found = false;
	for (let i = 0; i < req.rawHeaders.length; i += 2) {
		if (req.rawHeaders[i].toLowerCase() === 'content-type') {
			req.rawHeaders[i + 1] = RELABELLED;
			found = true;
		}
	}
	if (!found) req.rawHeaders.push('content-type', RELABELLED);
});
