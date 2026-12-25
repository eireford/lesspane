import { createHash } from 'node:crypto';
import { assistant } from '#lib/config.ts';
import { opsStore, type OpsStore } from '../ops/store.ts';

// Usage limits for the chat assistant and the agents' API, so a script can't run up the Gemini bill (see
// ../docs/conventions.md in the job-search hub). On Cloud Run the counts are shared by every instance
// (SharedLimits, in Firestore); ChatLimits, in one instance's memory, is the local form and the fallback.

/**
 * The visitor's IP address. Cloud Run's front end appends the address it saw to X-Forwarded-For, so the last
 * entry is the real one; anything before it came from the visitor and can be made up.
 */
export function clientIp(request: Request, fallback: () => string): string {
	const forwarded = request.headers.get('x-forwarded-for') ?? '';
	const entries = forwarded.split(',').map((e) => e.trim()).filter(Boolean);
	if (entries.length) return entries[entries.length - 1];
	try {
		return fallback();
	} catch {
		return 'unknown';
	}
}

export class ChatLimits {
	private minute = -1;
	private minuteCounts = new Map<string, number>();
	private day = '';
	private dayCount = 0;

	constructor(
		readonly perMinute: number,
		readonly perDay: number
	) {}

	/** Counts one request from this address; false once it has made more than `perMinute` this minute. */
	allowRequest(ip: string, now = Date.now()): boolean {
		const minute = Math.floor(now / 60_000);
		if (minute !== this.minute) {
			// A new minute: forget the last one, so the table never holds more than one minute of addresses.
			this.minute = minute;
			this.minuteCounts = new Map();
		}
		const count = (this.minuteCounts.get(ip) ?? 0) + 1;
		this.minuteCounts.set(ip, count);
		return count <= this.perMinute;
	}

	/** Counts one call to Gemini; false once this instance has made `perDay` today (UTC). */
	allowModelCall(now = Date.now()): boolean {
		const day = new Date(now).toISOString().slice(0, 10);
		if (day !== this.day) {
			this.day = day;
			this.dayCount = 0;
		}
		if (this.dayCount >= this.perDay) return false;
		this.dayCount++;
		return true;
	}
}

/**
 * The same two limits, counted in the shared counter store (Firestore `ops_usage` on Cloud Run, memory locally), so
 * three instances allow what one would, not three times as much. Addresses are never stored: the key holds a hash,
 * and counters expire after two days. If the store fails, the instance's own counters decide, so a Firestore
 * problem can loosen a limit to "per instance" but never switches it off and never blocks a visitor by itself.
 */
export class SharedLimits {
	private readonly local: ChatLimits;

	constructor(
		/** Names the counters, so the chat and the agents' API count apart. */
		readonly name: string,
		readonly perMinute: number,
		readonly perDay: number,
		private readonly store: () => OpsStore = opsStore
	) {
		this.local = new ChatLimits(perMinute, perDay);
	}

	/** Counts one request from this address; false once it has made more than `perMinute` this minute, on any instance. */
	async allowRequest(ip: string, now = Date.now()): Promise<boolean> {
		const minute = new Date(now).toISOString().slice(0, 16);
		const who = createHash('sha256').update(`lesspane-${this.name}:${ip}`).digest('hex').slice(0, 20);
		try {
			const [allowed] = await this.store().take(`${minute}_${this.name}_${who}`, 'requests', 1, this.perMinute);
			return allowed;
		} catch (e) {
			console.error(`[limits] shared counter failed for ${this.name}; using this instance's own`, e);
			return this.local.allowRequest(ip, now);
		}
	}

	/** Counts one model call; false once the site has made `perDay` today (UTC), on all instances together. */
	async allowModelCall(now = Date.now()): Promise<boolean> {
		if (!Number.isFinite(this.perDay)) return true;
		const day = new Date(now).toISOString().slice(0, 10);
		try {
			const [allowed] = await this.store().take(`${day}_${this.name}`, 'model_calls', 1, this.perDay);
			return allowed;
		} catch (e) {
			console.error(`[limits] shared counter failed for ${this.name}; using this instance's own`, e);
			return this.local.allowModelCall(now);
		}
	}
}

/** The one set of counters the chat endpoint uses. */
export const chatLimits = new SharedLimits('chat', assistant.requestsPerMinute, assistant.dailyModelCalls);
