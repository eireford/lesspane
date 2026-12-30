// /api/ops/*: the operations demo's dashboard data, developer bar and assistant runs.
// A sandbox id is a long random token held by the visitor's browser; anyone with it can use that sandbox, which only
// ever holds made-up data. Assistant runs stream newline-delimited JSON events while they work.

import { randomBytes } from 'node:crypto';
import { json } from '@sveltejs/kit';
import * as env from '$app/env/private';
import { opsDemo } from '#lib/config.ts';
import { limitReached } from '../alerts.ts';
import { ChatLimits, clientIp } from '../assistant/limits.ts';
import { chatLogLine } from '../chat-log.ts';
import * as agent from './agent.ts';
import { OpsLimits } from './limits.ts';
import { advanceDay, kpis, log, newSandbox, refresh, type Sandbox } from './records.ts';
import { opsStore } from './store.ts';
import { count, generate, seeded, type GenerateKind } from './synth.ts';
import { decide } from './tools.ts';

const SANDBOX_ID = /^sb_[A-Za-z0-9_-]{20,40}$/;
const KINDS: GenerateKind[] = ['busy-morning', 'messages', 'reviews', 'visits', 'invoices', 'payments', 'expenses', 'forecast'];
const LEASE_SECONDS = opsDemo.runSeconds + 60;
const perMinute = new ChatLimits(opsDemo.requestsPerMinute, Number.POSITIVE_INFINITY);

export class HttpError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

export async function view(sb: Sandbox, ip: string) {
	refresh(sb);
	return {
		sandbox: { ...sb, audit: [...sb.audit].slice(-150).reverse(), outbox: [...sb.outbox].reverse(), runs: [...sb.runs].reverse() },
		kpis: kpis(sb),
		limits: await new OpsLimits(opsStore()).remaining(ip),
		running: await opsStore().leased(sb.id),
		model: agent.model()
	};
}

export type View = Awaited<ReturnType<typeof view>>;

async function load(id: string): Promise<Sandbox> {
	if (!SANDBOX_ID.test(id)) throw new HttpError(404, 'No such sandbox.');
	const sb = await opsStore().get(id);
	if (!sb) throw new HttpError(404, 'This sandbox has expired. Start a new one.');
	return sb;
}

async function loadIdle(id: string): Promise<Sandbox> {
	const sb = await load(id);
	if (await opsStore().leased(id)) throw new HttpError(409, 'The assistant is working in this sandbox. Wait for it to finish.');
	return sb;
}

async function body(request: Request): Promise<Record<string, unknown>> {
	try {
		const b = await request.json();
		return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
	} catch {
		throw new HttpError(400, 'Send JSON.');
	}
}

/** Handles one /api/ops request. `path` is what follows /api/ops/. */
export async function handle(request: Request, path: string, getClientAddress: () => string, origin: string): Promise<Response> {
	const ip = clientIp(request, getClientAddress);
	try {
		if (!perMinute.allowRequest(ip)) {
			await limitReached('ops-per-minute');
			throw new HttpError(429, 'Too many requests at once. Please wait a minute.');
		}
		const from = request.headers.get('origin');
		if (request.method === 'POST' && from && from !== origin) throw new HttpError(403, 'Not allowed.');

		const parts = path.split('/').filter(Boolean);
		if (parts[0] !== 'sandboxes') throw new HttpError(404, 'Not found.');
		const [, id, action, approvalId] = parts;
		if (id && !SANDBOX_ID.test(id)) throw new HttpError(404, 'No such sandbox.');
		const store = opsStore();

		if (request.method === 'POST' && !id) {
			const sb = newSandbox(`sb_${randomBytes(18).toString('base64url')}`);
			await store.save(sb);
			return json(await view(sb, ip));
		}
		if (request.method === 'GET' && id && !action) return json(await view(await load(id), ip));
		if (request.method !== 'POST' || !id) throw new HttpError(405, 'Not allowed.');

		if (action === 'generate') {
			const kind = (await body(request)).kind as GenerateKind;
			if (!KINDS.includes(kind)) throw new HttpError(400, 'Unknown kind of record.');
			const sb = await loadIdle(id);
			const seed = randomBytes(4).readUInt32LE();
			const refused = await new OpsLimits(store).takeRecords(ip, count(sb, kind, seed));
			if (refused) throw new HttpError(429, refused);
			const made = generate(sb, kind, seeded(seed));
			log(sb, 'developer bar', 'data', `Generated ${made} records (${kind.replace('-', ' ')})`);
			await store.save(sb);
			return json(await view(sb, ip));
		}
		if (action === 'next-day') {
			const sb = await loadIdle(id);
			advanceDay(sb);
			log(sb, 'developer bar', 'data', `Moved the calendar to ${sb.today}`);
			await store.save(sb);
			return json(await view(sb, ip));
		}
		if (action === 'reset') {
			await loadIdle(id);
			const sb = newSandbox(id);
			await store.save(sb);
			return json(await view(sb, ip));
		}
		if (action === 'approvals' && approvalId) {
			const b = await body(request);
			if (b.decision !== 'approve' && b.decision !== 'reject') throw new HttpError(400, 'decision is approve or reject.');
			const text = typeof b.body === 'string' ? b.body.slice(0, 4000) : undefined;
			const sb = await loadIdle(id);
			try {
				decide(sb, approvalId, b.decision === 'approve', text);
			} catch (e) {
				const message = (e as Error).message;
				throw new HttpError(message === 'not_found' ? 404 : 409, message === 'not_found' ? 'No such approval.' : message);
			}
			await store.save(sb);
			return json(await view(sb, ip));
		}
		if (action === 'runs') {
			const b = await body(request);
			const task = typeof b.task === 'string' ? b.task.trim() : '';
			if (!task || task.length > 500) throw new HttpError(400, 'The task is 1 to 500 characters.');
			await load(id);
			if (!(await store.lease(id, LEASE_SECONDS))) throw new HttpError(409, 'The assistant is already working in this sandbox.');
			const refused = await new OpsLimits(store).takeRun(ip);
			if (refused) {
				await store.release(id);
				record(task, 'limit', ip);
				throw new HttpError(429, refused);
			}
			return stream(id, task, ip);
		}
		throw new HttpError(404, 'Not found.');
	} catch (e) {
		if (e instanceof HttpError) return json({ error: e.message }, { status: e.status, headers: e.status === 429 ? { 'Retry-After': '60' } : {} });
		throw e;
	}
}

const record = (question: string, outcome: string, ip: string, answer?: string, trace?: string) =>
	console.log(chatLogLine({ assistant: 'back-office demo', question, outcome, answer, ip, trace }, env.GOOGLE_CLOUD_PROJECT));

/** Runs the assistant and streams its events as NDJSON: start, step and action events, then done (or error). */
function stream(id: string, task: string, ip: string): Response {
	const encoder = new TextEncoder();
	let open = true;
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			const send = (event: Record<string, unknown>) => {
				if (!open) return;
				try {
					controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
				} catch {
					open = false;
				}
			};
			try {
				const sb = await load(id);
				const run = await agent.run(sb, task.toLowerCase() === 'routine' ? agent.ROUTINE : task, send);
				await opsStore().save(sb);
				record(task, run.status, ip, run.summary, run.trace);
				send({ type: 'done', run, ...(await view(sb, ip)), running: false });
			} catch (e) {
				console.error('[ops] run failed', e);
				record(task, 'failed', ip);
				send({ type: 'error', detail: 'The run failed. Nothing was sent; please try again.' });
			} finally {
				await opsStore().release(id);
				if (open) controller.close();
				open = false;
			}
		},
		cancel() {
			open = false; // The visitor left; the run finishes and is saved anyway.
		}
	});
	return new Response(body, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
}
