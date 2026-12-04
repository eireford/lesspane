// Where sandboxes and usage counters live: Firestore on Cloud Run (STORAGE=firestore), memory otherwise.
// A sandbox is one document with its JSON in one unindexed string field; a TTL policy on `expires_at` deletes it
// `opsDemo.sandboxHours` after its last change. Counters expire after two days. Staging has its own Firestore
// database, so the collection names are the same on both sites.

import * as env from '$app/env/private';
import type { Firestore } from '@google-cloud/firestore';
import { opsDemo } from '#lib/config.ts';
import { db } from '../store.ts';
import type { Sandbox } from './records.ts';

const SANDBOXES = 'ops_sandboxes';
const COUNTERS = 'ops_usage';
const COUNTER_MS = 2 * 86_400_000;

export interface OpsStore {
	get(id: string): Promise<Sandbox | null>;
	save(sb: Sandbox): Promise<void>;
	/** Locks a sandbox for one run; false if it is already locked. */
	lease(id: string, seconds: number): Promise<boolean>;
	release(id: string): Promise<void>;
	leased(id: string): Promise<boolean>;
	/** Adds `amount` to a counter unless that would pass `limit`. Returns [allowed, count after]. */
	take(key: string, field: string, amount: number, limit: number): Promise<[boolean, number]>;
	counter(key: string, field: string): Promise<number>;
}

export class MemoryStore implements OpsStore {
	private sandboxes = new Map<string, string>();
	private leases = new Map<string, number>();
	private counters = new Map<string, Record<string, number>>();

	async get(id: string) {
		const raw = this.sandboxes.get(id);
		return raw ? (JSON.parse(raw) as Sandbox) : null;
	}
	async save(sb: Sandbox) {
		this.sandboxes.set(sb.id, JSON.stringify(sb));
	}
	async lease(id: string, seconds: number) {
		if ((this.leases.get(id) ?? 0) > Date.now()) return false;
		this.leases.set(id, Date.now() + seconds * 1000);
		return true;
	}
	async release(id: string) {
		this.leases.delete(id);
	}
	async leased(id: string) {
		return (this.leases.get(id) ?? 0) > Date.now();
	}
	async take(key: string, field: string, amount: number, limit: number): Promise<[boolean, number]> {
		const counts = this.counters.get(key) ?? {};
		const current = counts[field] ?? 0;
		if (current + amount > limit) return [false, current];
		counts[field] = current + amount;
		this.counters.set(key, counts);
		return [true, current + amount];
	}
	async counter(key: string, field: string) {
		return this.counters.get(key)?.[field] ?? 0;
	}
}

export class FirestoreStore implements OpsStore {
	constructor(private readonly firestore: () => Promise<Firestore>) {}

	private async doc(collection: string, id: string) {
		return (await this.firestore()).collection(collection).doc(id);
	}
	async get(id: string) {
		const snap = await (await this.doc(SANDBOXES, id)).get();
		const raw = snap.exists ? (snap.get('data') as string | undefined) : undefined;
		return raw ? (JSON.parse(raw) as Sandbox) : null;
	}
	async save(sb: Sandbox) {
		const expires = new Date(Date.now() + opsDemo.sandboxHours * 3_600_000);
		await (await this.doc(SANDBOXES, sb.id)).set({ data: JSON.stringify(sb), expires_at: expires }, { merge: true });
	}
	async lease(id: string, seconds: number) {
		const fs = await this.firestore();
		const ref = fs.collection(SANDBOXES).doc(id);
		return fs.runTransaction(async (tx) => {
			const snap = await tx.get(ref);
			const until = snap.exists ? (snap.get('lease_until') as { toMillis(): number } | null | undefined) : null;
			if (until && until.toMillis() > Date.now()) return false;
			tx.set(ref, { lease_until: new Date(Date.now() + seconds * 1000) }, { merge: true });
			return true;
		});
	}
	async release(id: string) {
		await (await this.doc(SANDBOXES, id)).set({ lease_until: null }, { merge: true });
	}
	async leased(id: string) {
		const snap = await (await this.doc(SANDBOXES, id)).get();
		const until = snap.exists ? (snap.get('lease_until') as { toMillis(): number } | null | undefined) : null;
		return !!until && until.toMillis() > Date.now();
	}
	async take(key: string, field: string, amount: number, limit: number): Promise<[boolean, number]> {
		const fs = await this.firestore();
		const ref = fs.collection(COUNTERS).doc(key);
		return fs.runTransaction(async (tx) => {
			const snap = await tx.get(ref);
			const current = Number((snap.exists && snap.get(field)) || 0);
			if (current + amount > limit) return [false, current] as [boolean, number];
			tx.set(ref, { [field]: current + amount, expires_at: new Date(Date.now() + COUNTER_MS) }, { merge: true });
			return [true, current + amount] as [boolean, number];
		});
	}
	async counter(key: string, field: string) {
		const snap = await (await this.doc(COUNTERS, key)).get();
		return Number((snap.exists && snap.get(field)) || 0);
	}
}

let current: OpsStore | null = null;
export const opsStore = (): OpsStore => (current ??= env.STORAGE === 'firestore' ? new FirestoreStore(db) : new MemoryStore());

/** For tests: use this store instead. */
export const setOpsStore = (s: OpsStore | null) => {
	current = s;
};
