import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteRequest } from './store';

// Retention and deletion, with an in-memory store and the calendar call captured.

vi.mock('$app/env/private', () => ({}));

let rows: QuoteRequest[] = [];
vi.mock('./store.ts', () => ({
	getRequest: async (id: string) => rows.find((r) => r.id === id) ?? null,
	listRequestsVisitedBefore: async (day: string, limit: number) =>
		rows
			.filter((r) => r.preferred_date < day)
			.sort((a, b) => a.preferred_date.localeCompare(b.preferred_date))
			.slice(0, limit),
	deleteRequest: async (id: string) => {
		rows = rows.filter((r) => r.id !== id);
	}
}));
const removed: string[] = [];
vi.mock('./calendar.ts', () => ({
	removeEvent: async (r: QuoteRequest) => {
		removed.push(r.id);
	}
}));

const { retention } = await import('#lib/config.ts');
const { cutoffDay, deletable, deleteByOwner, purgeExpired } = await import('./retention.ts');

const row = (id: string, status: QuoteRequest['status'], preferred_date: string) =>
	({ id, status, preferred_date, name: 'Private Person', email: 'private@example.com', phone: '(410) 555-0100', address: '1 Secret St' }) as QuoteRequest;

const logs: string[] = [];
beforeEach(() => {
	rows = [];
	removed.length = 0;
	logs.length = 0;
	vi.spyOn(console, 'log').mockImplementation((line: string) => void logs.push(line));
});

describe('the cutoff day', () => {
	it('is the same day, that many months back', () => {
		expect(cutoffDay('2026-12-24', 24)).toBe('2024-12-24');
		expect(cutoffDay('2026-03-15', 6)).toBe('2025-09-15');
	});

	it('uses the last day of a shorter month', () => {
		expect(cutoffDay('2026-05-31', 1)).toBe('2026-04-30');
		expect(cutoffDay('2028-02-29', 12)).toBe('2027-02-28');
	});
});

describe('deleting by age', () => {
	it('deletes finished requests past the period, with their calendar events, and nothing else', async () => {
		rows = [
			row('old-done', 'done', '2024-12-23'),
			row('old-cancelled', 'cancelled', '2024-01-05'),
			row('old-but-open', 'confirmed', '2024-06-01'), // never by age: someone still has to deal with it
			row('on-the-day', 'done', '2024-12-24'), // the cutoff day itself is kept
			row('recent-done', 'done', '2026-11-01')
		];
		expect(await purgeExpired('2026-12-24')).toBe(2);
		expect(rows.map((r) => r.id).sort()).toEqual(['old-but-open', 'on-the-day', 'recent-done']);
		expect(removed.sort()).toEqual(['old-cancelled', 'old-done']);
	});

	it('takes at most one batch in a pass', async () => {
		rows = Array.from({ length: retention.batch + 7 }, (_, i) => row(`r${i}`, 'done', '2020-01-01'));
		expect(await purgeExpired('2026-12-24')).toBe(retention.batch);
		expect(rows).toHaveLength(7);
	});

	it('logs each deletion without the customer’s details', async () => {
		rows = [row('old-done', 'done', '2024-01-01')];
		await purgeExpired('2026-12-24');
		expect(logs).toHaveLength(1);
		expect(JSON.parse(logs[0])).toMatchObject({ component: 'retention', id: 'old-done', why: 'retention', by: 'system' });
		expect(logs[0]).not.toMatch(/Private|private@|555|Secret/);
	});

	it('never throws: a failed pass counts nothing', async () => {
		rows = [row('old-done', 'done', '2024-01-01')];
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		removed.push = () => {
			throw new Error('calendar down');
		};
		try {
			expect(await purgeExpired('2026-12-24')).toBe(0);
		} finally {
			delete (removed as { push?: unknown }).push;
			spy.mockRestore();
		}
	});
});

describe('deleting by the owner', () => {
	it('deletes a finished request and says who did', async () => {
		rows = [row('a', 'cancelled', '2026-12-30')];
		expect(await deleteByOwner('a', 'boss@example.com')).toBe(true);
		expect(rows).toEqual([]);
		expect(JSON.parse(logs[0])).toMatchObject({ why: 'owner', by: 'boss@example.com', id: 'a' });
	});

	it('refuses an open request, an unknown one and an empty id', async () => {
		rows = [row('new', 'new', '2026-12-30'), row('conf', 'confirmed', '2026-12-30'), row('wait', 'awaiting_customer', '2026-12-30')];
		for (const id of ['new', 'conf', 'wait', 'nope', '']) expect(await deleteByOwner(id, 'boss@example.com')).toBe(false);
		expect(rows).toHaveLength(3);
		expect(deletable(null)).toBe(false);
	});
});
