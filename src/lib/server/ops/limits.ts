// Caps that keep the public demo affordable: per visitor (by IP address) and for the whole site, per UTC day.
// Counters live in the ops store (Firestore on Cloud Run), so they hold across instances. IP addresses are never
// stored: the key is a hash, and counters expire after two days.

import { createHash } from 'node:crypto';
import { opsDemo } from '#lib/config.ts';
import { limitReached } from '../alerts.ts';
import type { OpsStore } from './store.ts';

const day = () => new Date().toISOString().slice(0, 10);
const visitor = (ip: string) => `${day()}_v_${createHash('sha256').update(`lesspane-ops:${ip}`).digest('hex').slice(0, 20)}`;
const site = () => `${day()}_site`;

export class OpsLimits {
	constructor(private readonly store: OpsStore) {}

	/** Counts one assistant run. Returns why it isn't allowed, or null. */
	async takeRun(ip: string): Promise<string | null> {
		const [allowed] = await this.store.take(visitor(ip), 'runs', 1, opsDemo.runsPerVisitor);
		if (!allowed) {
			await limitReached('ops-visitor-runs');
			return `That's the ${opsDemo.runsPerVisitor} assistant runs a visitor gets today. The dashboard still works; come back tomorrow for more.`;
		}
		const [siteAllowed] = await this.store.take(site(), 'runs', 1, opsDemo.runsPerDay);
		if (!siteAllowed) {
			await this.store.take(visitor(ip), 'runs', -1, opsDemo.runsPerVisitor);
			await limitReached('ops-site-runs');
			return 'The demo has used its assistant runs for today across all visitors. Please come back tomorrow.';
		}
		return null;
	}

	async takeRecords(ip: string, amount: number): Promise<string | null> {
		const [allowed, used] = await this.store.take(visitor(ip), 'records', amount, opsDemo.recordsPerVisitor);
		if (allowed) return null;
		await limitReached('ops-visitor-records', `asked for ${amount} more after ${used}`);
		const left = Math.max(0, opsDemo.recordsPerVisitor - used);
		return `That would pass the ${opsDemo.recordsPerVisitor} made-up records a visitor gets today (${left} left). Try a smaller batch, or come back tomorrow.`;
	}

	async remaining(ip: string) {
		const key = visitor(ip);
		return {
			runs_left: Math.max(0, opsDemo.runsPerVisitor - (await this.store.counter(key, 'runs'))),
			records_left: Math.max(0, opsDemo.recordsPerVisitor - (await this.store.counter(key, 'records'))),
			runs_per_visitor: opsDemo.runsPerVisitor,
			records_per_visitor: opsDemo.recordsPerVisitor,
			site_runs_left: Math.max(0, opsDemo.runsPerDay - (await this.store.counter(site(), 'runs')))
		};
	}
}

export type Limits = Awaited<ReturnType<OpsLimits['remaining']>>;
