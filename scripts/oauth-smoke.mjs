// Plays an AI assistant's app signing its person in to the MCP server (OAuth, src/lib/server/oauth.ts), end to
// end over HTTP: discovery, registration, the email step, Allow, the token, and a signed-in tool call.
//
//   npm run build && node --env-file=.env server.js > .data/oauth.log 2>&1 &     (PORT and ORIGIN set to match)
//   npm run smoke:oauth -- --url http://localhost:5184 --log .data/oauth.log
//
// Run it against the built server (server.js), not `npm run dev`: only the build refuses form posts from other
// origins, and the token step checks that /oauth/token is let through. The approval link is read from the server's
// log, where a local server writes its emails, so this is for local use only: it cannot read anyone's inbox.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const arg = (name, fallback) => {
	const i = process.argv.indexOf(`--${name}`);
	return i > 0 ? process.argv[i + 1] : fallback;
};
const base = arg('url', 'http://localhost:5173').replace(/\/$/, '');
const logFile = arg('log');
// Against a local server, count this script as its own caller. The site limits requests per address and reads the
// address from the last X-Forwarded-For entry, which on Cloud Run is the real one (added by Google's front end, so
// nobody outside can choose it). Locally nothing adds it, and several test scripts run back to back would share
// one address and trip the limit. Never sent to a deployed site.
if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(base)) {
	const realFetch = globalThis.fetch;
	globalThis.fetch = (url, init = {}) => realFetch(url, { ...init, headers: { ...init.headers, 'x-forwarded-for': '198.51.100.21' } });
}

if (!logFile) {
	console.error('Give the server log with --log <file>: the approval link is read from it.');
	process.exit(2);
}

let failed = 0;
const step = (ok, what, detail = '') => {
	console.log(`${ok ? '✓' : '✗'} ${what}${ok || !detail ? '' : `: ${detail}`}`);
	if (!ok) failed++;
	return ok;
};
const stop = () => {
	console.log(failed ? `\n${failed} step(s) failed` : '\nAll steps passed');
	process.exit(failed ? 1 : 0);
};
const email = `oauth-smoke-${randomBytes(3).toString('hex')}@example.com`;
const redirect = 'https://assistant.example/callback';
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(8).toString('hex');
const rpc = (body, headers = {}) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', ...body }) });
const call = (name, headers) => rpc({ id: 1, method: 'tools/call', params: { name, arguments: {} } }, headers);

// 1. Without a token, the tool that needs one answers 401 and says where to look.
const anonymous = await call('list_my_bookings');
const challengeHeader = anonymous.headers.get('www-authenticate') ?? '';
const metaUrl = /resource_metadata="([^"]+)"/.exec(challengeHeader)?.[1];
if (!step(anonymous.status === 401 && !!metaUrl, 'list_my_bookings without a token → 401 with the metadata address', `${anonymous.status} ${challengeHeader}`)) stop();

// 2. Discovery.
const resource = await (await fetch(metaUrl)).json();
step(resource.resource === `${base}/mcp`, 'the resource is this MCP endpoint', resource.resource);
step((await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).status === 200, 'the metadata also answers at the path of the resource');
const as = await (await fetch(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
step(as.code_challenge_methods_supported?.includes('S256') && !!as.registration_endpoint, 'the authorization server offers PKCE and registration');

// 3. Registration.
const registered = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'OAuth smoke test', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }) });
const client = await registered.json();
if (!step(registered.status === 201 && !!client.client_id, 'registers as a public client', `${registered.status}`)) stop();
const evil = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) });
step(evil.status === 400, 'a plain-http redirect address is refused', `${evil.status}`);

// 4. The page the person sees, and the email step.
const authorize = `${as.authorization_endpoint}?${new URLSearchParams({ client_id: client.client_id, redirect_uri: redirect, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state, resource: resource.resource })}`;
const page = await (await fetch(authorize)).text();
step(page.includes('OAuth smoke test') && page.includes('assistant.example'), 'the sign-in page names the app and where the answer goes');
const wrong = await (await fetch(authorize.replace(encodeURIComponent(redirect), encodeURIComponent('https://evil.example/cb')))).text();
step(wrong.includes('did not register') && !wrong.includes('name="email"'), 'an unregistered redirect address gets an explanation and no form');
let cookie = '';
const form = (url, fields = {}, jar = cookie) => fetch(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, accept: 'text/html', ...(jar && { cookie: jar }) }, body: new URLSearchParams(fields) });
const asked = await form(authorize, { email });
cookie = (asked.headers.get('set-cookie') ?? '').split(';')[0];
step((await asked.text()).includes('Check your email') && cookie.startsWith('lp_oauth_browser='), 'entering an email says to check it, and marks this browser', `${asked.status}`);

// 5. The emailed link (from the local server's log).
await new Promise((r) => setTimeout(r, 300));
const log = readFileSync(logFile, 'utf8');
const at = log.lastIndexOf(`to=${email}`);
const link = at < 0 ? null : /https?:\/\/\S+\/oauth\/approve\?t=\S+/.exec(log.slice(at))?.[0];
if (!step(!!link, 'the approval email was sent to that address', 'no email found in the log')) stop();
const approveUrl = link.replace(/^https?:\/\/[^/]+/, base);
const stranger = await (await fetch(approveUrl)).text();
step(stranger.includes('browser where you typed') && !stranger.includes('>Allow<'), 'in any other browser the link offers nothing to press');
const strangerAllow = await form(approveUrl.replace('?t=', '?/allow&t='), {}, '');
step(strangerAllow.status === 403 && !(await strangerAllow.text()).includes('assistant.example/callback?'), 'and Allow posted from another browser is refused, without using the link up', `${strangerAllow.status}`);
const approvePage = await (await fetch(approveUrl, { headers: { cookie } })).text();
step(approvePage.includes('OAuth smoke test') && approvePage.includes(email) && approvePage.includes('Allow'), 'the approval page names the app and the address');

// 6. Opening the link changed nothing; pressing Allow sends the person back with a code.
const allow = await form(approveUrl.replace('?t=', '?/allow&t='));
const back = /href="(https:\/\/assistant\.example\/callback\?[^"]+)"/.exec(await allow.text())?.[1]?.replaceAll('&amp;', '&');
if (!step(!!back, 'Allow returns the app’s address with a code', `${allow.status}`)) stop();
const returned = new URL(back).searchParams;
step(returned.get('state') === state, 'the app’s state comes back unchanged');
const again = await (await form(approveUrl.replace('?t=', '?/allow&t='))).text();
step(again.includes('expired or was already used') && !again.includes('assistant.example/callback?'), 'the emailed link works once');

// 7. The token: a form post with no Origin, as an app's server sends it.
const token = (fields) => fetch(as.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', client_id: client.client_id, redirect_uri: redirect, resource: resource.resource, ...fields }) });
const badVerifier = await token({ code: returned.get('code'), code_verifier: 'x'.repeat(50) });
step(badVerifier.status === 400 && (await badVerifier.json()).error === 'invalid_grant', 'a wrong PKCE verifier is refused', `${badVerifier.status}`);
const traded = await token({ code: returned.get('code'), code_verifier: verifier });
const tokens = traded.status === 200 ? await traded.json() : {};
if (!step(!!tokens.access_token && tokens.expires_in === 3600, 'the code and verifier buy a one-hour token', `${traded.status} ${traded.status === 200 ? '' : await traded.text()}`)) stop();
const replay = await token({ code: returned.get('code'), code_verifier: verifier });
step(replay.status === 400, 'the code works once', `${replay.status}`);
const otherForm = await form(`${base}/quote`, { a: 'b' }).then((r) => r.status);
const foreign = await fetch(`${base}/book`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' }, body: 'a=b' });
step(foreign.status === 403, 'every other form on the site still refuses posts from another origin', `${foreign.status} (same-origin control: ${otherForm})`);

// 8. Signed in.
const auth = { authorization: `Bearer ${tokens.access_token}` };
const mine = await call('list_my_bookings', auth);
const list = mine.status === 200 ? (await mine.json()).result?.structuredContent : null;
step(list?.email === email && Array.isArray(list.bookings), 'list_my_bookings answers for the approved address', `${mine.status}`);
const tampered = await call('get_business_info', { authorization: `Bearer ${tokens.access_token.slice(0, -3)}abc` });
step(tampered.status === 401 && (tampered.headers.get('www-authenticate') ?? '').includes('invalid_token'), 'a tampered token is refused, even for a tool that needs none', `${tampered.status}`);
step((await call('get_business_info')).status === 200, 'with no token, the open tools still work');
stop();
