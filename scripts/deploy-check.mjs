#!/usr/bin/env node
// The check a build runs against the service it has just deployed (cloudbuild.yaml, step "deploy-check"), using
// only Node built-ins. It answers three questions a plain "did the home page load" cannot:
//   1. Is the NEW release serving? /health must name this checkout's version and the expected environment.
//   2. Does each part of the site answer as it should: pages, the private pages refusing, the error page?
//   3. Do the three ways to a price agree: the page, the HTTP API and the MCP server?
// It never books: every call is read-only or a quote. Run it by hand against any copy:
//   node scripts/deploy-check.mjs https://lesspane.net [--env staging] [--wait 90]
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: opts, positionals } = parseArgs({
	allowPositionals: true,
	options: { env: { type: 'string', default: '' }, wait: { type: 'string', default: '90' } }
});
const base = (positionals[0] ?? '').replace(/\/$/, '');
if (!base) {
	console.error('usage: node scripts/deploy-check.mjs <base url> [--env staging|production|local] [--wait seconds]');
	process.exit(2);
}
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

let failed = 0;
const pass = (name, detail = '') => console.log(`✓ ${name}${detail ? `  ${detail}` : ''}`);
const fail = (name, detail) => {
	failed++;
	console.error(`✗ ${name}  ${detail}`);
};
async function check(name, run) {
	try {
		pass(name, (await run()) ?? '');
	} catch (e) {
		fail(name, e instanceof Error ? e.message : String(e));
	}
}
const expect = (ok, message) => {
	if (!ok) throw new Error(message);
};
// Against a local server, count this script as its own caller. The site limits requests per address and reads the
// address from the last X-Forwarded-For entry, which on Cloud Run is the real one (added by Google's front end, so
// nobody outside can choose it). Locally nothing adds it, and several test scripts run back to back would share
// one address and trip the limit. Never sent to a deployed site.
if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(base)) {
	const realFetch = globalThis.fetch;
	globalThis.fetch = (url, init = {}) => realFetch(url, { ...init, headers: { ...init.headers, 'x-forwarded-for': '198.51.100.22' } });
}

const get = (path, init = {}) => fetch(`${base}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...init });
const post = (path, body, headers = {}) =>
	get(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

// 1. The new release is the one serving. A new revision takes a moment to get the traffic, so wait for it.
await check(`/health says version ${version}${opts.env ? ` on ${opts.env}` : ''}`, async () => {
	const until = Date.now() + Number(opts.wait) * 1000;
	// eslint-disable-next-line no-useless-assignment -- the starting value is what a first failed request reports
	let last = 'no answer';
	for (;;) {
		try {
			const res = await get('/health');
			const body = res.ok ? await res.json() : null;
			last = body ? JSON.stringify(body) : `HTTP ${res.status}`;
			if (body?.ok && body.version === version && (!opts.env || body.env === opts.env)) return last;
		} catch (e) {
			last = String(e);
		}
		if (Date.now() > until) throw new Error(`still ${last} after ${opts.wait}s`);
		await new Promise((r) => setTimeout(r, 3000));
	}
});

// 2. Each part answers as it should.
const pages = [
	['/', 'priced in a minute'],
	['/quote', 'floors'],
	['/built', 'Under the hood'],
	['/agents', 'request_booking'],
	['/privacy', 'What this site collects'],
	['/contact', 'Send us a message'],
	['/trust', 'Who can see a booking'],
	['/evals', 'How the AI is tested'],
	['/llms.txt', 'LessPane'],
	['/openapi.json', '"openapi"'],
	['/sitemap.xml', '<urlset'],
	['/robots.txt', 'Sitemap:'],
	['/.well-known/security.txt', 'Contact: mailto:'],
	['/.well-known/oauth-protected-resource', '"authorization_servers"'],
	['/.well-known/oauth-authorization-server', '"token_endpoint"']
];
for (const [path, marker] of pages) {
	await check(`GET ${path}`, async () => {
		const res = await get(path);
		expect(res.status === 200, `HTTP ${res.status}`);
		const text = await res.text();
		expect(text.toLowerCase().includes(marker.toLowerCase()), `the page lacks "${marker}"`);
	});
}
await check('a page that does not exist is a 404, not a 200', async () => {
	expect((await get('/no-such-page')).status === 404, 'expected 404');
	expect((await get('/manage/not-a-real-link')).status === 404, 'a made-up manage link must be 404');
});
await check('the owner and crew pages turn a stranger away', async () => {
	for (const path of ['/admin', '/admin/api/requests', '/crew']) {
		const { status } = await get(path);
		expect([401, 303, 404].includes(status), `${path} answered ${status}`);
	}
	const bearer = await get('/admin', { headers: { authorization: 'Bearer not.a.token' } });
	expect(bearer.status === 401, `a made-up bearer token got ${bearer.status}`);
});
await check('security headers', async () => {
	const h = (await get('/')).headers;
	const want = {
		'content-security-policy': "default-src 'self'",
		'strict-transport-security': 'max-age=31536000',
		'x-content-type-options': 'nosniff',
		'x-frame-options': 'DENY',
		'referrer-policy': 'strict-origin-when-cross-origin',
		'permissions-policy': 'camera=()',
		'cross-origin-opener-policy': 'same-origin'
	};
	for (const [name, part] of Object.entries(want)) expect((h.get(name) ?? '').includes(part), `${name} is "${h.get(name)}"`);
	if (opts.env === 'staging') expect((h.get('x-robots-tag') ?? '').includes('noindex'), 'staging must send noindex');
	if (opts.env === 'production') expect(!h.get('x-robots-tag'), 'production must not send noindex');
});

// 3. One price, three ways. The page's price comes from config.ts in the browser bundle, the API's and the MCP
// server's from computeQuote on the server: if a deploy left them disagreeing, customers and agents see two prices.
let apiTotal;
await check('HTTP API: a quote for the family package', async () => {
	const res = await post('/api/v1/quotes', { package: 'family' });
	expect(res.status === 200, `HTTP ${res.status}`);
	const body = await res.json();
	expect(Number.isFinite(body.total) && body.total > 0 && typeof body.quote_id === 'string', `unexpected body ${JSON.stringify(body).slice(0, 200)}`);
	apiTotal = body.total;
	return `$${body.total}`;
});
await check('HTTP API: a refusal is a 4xx with an error code', async () => {
	const res = await post('/api/v1/quotes', { package: 'no-such-package' });
	const body = await res.json();
	expect(res.status >= 400 && res.status < 500 && body?.error?.code, `HTTP ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
});
await check('HTTP API: a POST with no content type reaches the API (server.js)', async () => {
	// A made-up token: the right answer is the API's own "not found", not SvelteKit's 403 for cross-site forms.
	const res = await get(`/api/v1/bookings/${'a'.repeat(32)}/cancel`, { method: 'POST' });
	const text = await res.text();
	expect(res.status === 404, `HTTP ${res.status}: ${text.slice(0, 80)}`);
	expect(text.includes('"not_found"'), 'not the API’s own refusal');
});

await check('every other form still refuses a post from another site', async () => {
	const res = await get('/book', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://deploy-check.example' }, body: 'a=b' });
	expect(res.status === 403, `HTTP ${res.status}`);
});

await check('MCP: the tool that needs sign-in answers 401 and says where to sign in', async () => {
	const res = await post('/mcp', { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'list_my_bookings', arguments: {} } });
	expect(res.status === 401, `HTTP ${res.status}`);
	expect((res.headers.get('www-authenticate') ?? '').includes(`resource_metadata="${base}/.well-known/oauth-protected-resource"`), `challenge: ${res.headers.get('www-authenticate')}`);
	const bad = await post('/mcp', { jsonrpc: '2.0', id: 10, method: 'ping' }, { authorization: 'Bearer not-a-token' });
	expect(bad.status === 401, `a bad token got HTTP ${bad.status}`);
});

await check('MCP: initialize, list the tools, and the same price', async () => {
	const rpc = async (id, method, params = {}) => {
		const res = await post('/mcp', { jsonrpc: '2.0', id, method, params }, { accept: 'application/json, text/event-stream' });
		expect(res.status === 200, `${method}: HTTP ${res.status}`);
		const body = await res.json();
		expect(!body.error, `${method}: ${JSON.stringify(body.error)}`);
		return body.result;
	};
	const init = await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'deploy-check', version } });
	expect(init.serverInfo?.version === version, `the MCP server says version ${init.serverInfo?.version}`);
	const names = (await rpc(2, 'tools/list')).tools.map((t) => t.name);
	for (const tool of ['get_business_info', 'check_service_area', 'get_quote', 'request_booking', 'get_booking', 'reschedule_booking', 'cancel_booking', 'list_my_bookings']) {
		expect(names.includes(tool), `no ${tool} tool`);
	}
	const quote = await rpc(3, 'tools/call', { name: 'get_quote', arguments: { package: 'family' } });
	expect(!quote.isError, `get_quote refused: ${quote.content?.[0]?.text?.slice(0, 200)}`);
	expect(quote.structuredContent.total === apiTotal, `MCP says $${quote.structuredContent.total}, the API $${apiTotal}`);
	return `${names.length} tools, $${quote.structuredContent.total}`;
});
await check('the home page shows that price', async () => {
	const html = await (await get('/')).text();
	expect(apiTotal !== undefined && html.includes(`$${apiTotal}`), `no "$${apiTotal}" on the home page`);
});
await check('the chat endpoint refuses another site’s page', async () => {
	const res = await post('/api/chat', { messages: [{ role: 'user', text: 'hi' }] }, { origin: 'https://example.com' });
	expect(res.status === 403, `HTTP ${res.status}`);
});

console.log(failed ? `\n${failed} check(s) failed against ${base}.` : `\nAll checks passed against ${base} (version ${version}).`);
process.exit(failed ? 1 : 0);
