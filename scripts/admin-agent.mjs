#!/usr/bin/env node
// Use LessPane's owner pages as the AI agent (docs/agent-admin.md): read-only, plus the screenshot test.
//
//   npm run admin:agent -- whoami                 who the site thinks you are, and what you may do
//   npm run admin:agent -- requests               the requests, contact details masked
//   npm run admin:agent -- runs [<run id>]        the screenshot test's runs, or one run's results
//   npm run admin:agent -- test                   start the screenshot test and follow it; exits 1 if it fails
//   npm run admin:agent -- email                  send a TEST email to the owner's own address; exits 1 unless sent
//   npm run admin:agent -- get /admin/<path>      any other page under /admin, as it comes
//
// Options: --site <origin> (default: staging, from LESSPANE_STAGING_URL), --prod (https://lesspane.com),
//          --agent <service account> (default lesspane-agent@lesspane.iam.gserviceaccount.com).
//
// The token comes from gcloud, signed in as a person allowed to act as the agent
// (roles/iam.serviceAccountOpenIdTokenCreator on that account only). It lasts an hour, is good for one site only,
// and is never printed or saved.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const args = process.argv.slice(2);
const flag = (name) => {
	const i = args.indexOf(name);
	if (i === -1) return undefined;
	const [, value] = args.splice(i, 2);
	return value;
};
const prod = args.includes('--prod') && args.splice(args.indexOf('--prod'), 1);
const site = (flag('--site') ?? (prod ? 'https://lesspane.com' : (process.env.LESSPANE_STAGING_URL ?? ''))).replace(/\/$/, '');
if (!site) {
	console.error('Staging is unlisted: set LESSPANE_STAGING_URL="$(npm run -s staging:url)", or use --site or --prod.');
	process.exit(2);
}
const agent = flag('--agent') ?? process.env.LESSPANE_AGENT ?? 'lesspane-agent@lesspane.iam.gserviceaccount.com';
const [command = 'whoami', ...rest] = args;

// The ID token comes straight from Google's IAM Credentials API (generateIdToken), called as the person signed in to
// gcloud. That needs only roles/iam.serviceAccountOpenIdTokenCreator on the agent: `gcloud auth print-identity-token
// --impersonate-service-account` would also need the broader Token Creator role, since it gets an access token first.
let token;
async function getToken() {
	if (token) return token;
	let access;
	try {
		access = (await run('gcloud', ['auth', 'print-access-token', '--quiet'], { timeout: 60_000 })).stdout.trim();
	} catch (e) {
		fail(`gcloud isn't signed in (${String(e.stderr ?? e.message).trim().split('\n')[0]}). Run: gcloud auth login`);
	}
	const res = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(agent)}:generateIdToken`, {
		method: 'POST',
		headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
		body: JSON.stringify({ audience: site, includeEmail: true })
	});
	const body = await res.json().catch(() => ({}));
	if (!res.ok || !body.token) fail(`Google wouldn't issue a token for ${agent}: ${body.error?.message ?? res.status}`);
	token = body.token;
	return token;
}

async function call(path, init = {}) {
	const res = await fetch(site + path, {
		...init,
		redirect: 'manual',
		headers: { ...init.headers, authorization: `Bearer ${await getToken()}` }
	});
	if (res.status === 401 || res.status === 403) {
		const body = await res.json().catch(() => ({}));
		fail(`${res.status} from ${site}${path}: ${body.error_description ?? res.statusText}`);
	}
	return res;
}

async function getJson(path) {
	const res = await call(path);
	if (!res.ok) fail(`${res.status} from ${site}${path}`);
	return res.json();
}

function fail(message) {
	console.error(message);
	process.exit(1);
}

const show = (value) => console.log(JSON.stringify(value, null, 2));

switch (command) {
	case 'whoami':
		show(await getJson('/admin/api/whoami'));
		break;

	case 'requests': {
		const { total, counts, masked, requests } = await getJson('/admin/api/requests');
		console.log(`${total} requests on ${site}${masked ? ' (contact details masked)' : ''}: ${JSON.stringify(counts)}`);
		for (const r of requests) {
			console.log(`  ${r.created_at.slice(0, 16)}  ${r.status.padEnd(18)} ${String(r.source ?? 'booking').padEnd(8)} $${r.quoted_price}  ${r.zip}  ${r.name} ${r.email}`);
		}
		break;
	}

	case 'runs': {
		if (rest[0]) {
			show(await getJson(`/admin/api/test-runs?run=${encodeURIComponent(rest[0])}`));
			break;
		}
		const { runs } = await getJson('/admin/api/test-runs');
		for (const r of runs) {
			console.log(`${r.id}  ${r.status.padEnd(7)} ${r.passed}/${r.total}  v${r.version}  by ${r.by}  ${r.started_at}`);
			for (const f of r.failures) console.log(`    ${f.viewport} ${f.path}: ${f.problems.join('; ')}`);
		}
		break;
	}

	case 'test': {
		const res = await call('/admin/tests/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
		if (!res.ok) {
			const body = await res.json().catch(() => ({}));
			fail(`${res.status}: ${body.error ?? res.statusText}`);
		}
		const decoder = new TextDecoder();
		let buffer = '';
		let final;
		for await (const chunk of res.body) {
			buffer += decoder.decode(chunk, { stream: true });
			let nl;
			while ((nl = buffer.indexOf('\n')) !== -1) {
				const line = buffer.slice(0, nl).trim();
				buffer = buffer.slice(nl + 1);
				if (!line) continue;
				const event = JSON.parse(line);
				if (event.type === 'start') console.log(`Screenshot test ${event.run.id} on ${site}: ${event.run.planned} screenshots`);
				if (event.type === 'shot') {
					const s = event.shot;
					console.log(`${s.ok ? 'ok  ' : 'FAIL'} ${String(event.done).padStart(2)}/${event.planned} ${s.viewport.padEnd(7)} ${s.status ?? '---'} ${s.path}${s.ok ? '' : `  ${s.problems.join('; ')}`}`);
				}
				if (event.type === 'error') fail(`The test stopped: ${event.message}`);
				if (event.type === 'done') final = event.run;
			}
		}
		if (!final) fail('The test ended without a result.');
		console.log(`${final.status}: ${final.shots.filter((s) => s.ok).length}/${final.shots.length}${final.message ? ` (${final.message})` : ''}`);
		process.exit(final.status === 'passed' ? 0 : 1);
		break;
	}

	case 'email': {
		// A TEST email to the owner's own address through the real sending; then look for its subject in the inbox.
		const res = await call('/admin/api/test-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
		const result = await res.json();
		show(result);
		process.exit(result.outcome === 'sent' ? 0 : 1);
		break;
	}

	case 'get': {
		const path = rest[0];
		if (!path?.startsWith('/admin')) fail('Give a path under /admin, e.g. get /admin/api/whoami');
		const res = await call(path);
		console.log(`${res.status} ${res.headers.get('content-type') ?? ''}`);
		console.log(await res.text());
		break;
	}

	default:
		fail(`Unknown command "${command}". Try: whoami, requests, runs, test, email, get /admin/<path>`);
}
