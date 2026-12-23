import { describe, expect, it } from 'vitest';
import { groupRequests } from './request-groups';
import { sampleRequests } from './server/demo';

describe('the owner’s list', () => {
	const requests = sampleRequests(new Date('2026-11-24T15:00:00Z'));
	const groups = groupRequests(requests);

	it('puts what needs a decision first and what is over last', () => {
		expect(groups.map((g) => g.id)).toEqual(['todo', 'upcoming', 'waiting', 'past']);
		expect(groups[0].requests.every((r) => r.status === 'new')).toBe(true);
		expect(groups[3].requests.map((r) => r.status).sort()).toEqual(['cancelled', 'done']);
	});

	it('orders visits by day, mornings first', () => {
		const days = groups[1].requests.map((r) => r.preferred_date);
		expect(days).toEqual([...days].sort());
		expect(groups[1].requests[0].name).toBe('Sam Whitby'); // today's
	});

	it('keeps every request exactly once, and leaves out empty groups', () => {
		expect(groups.flatMap((g) => g.requests).length).toBe(requests.length);
		expect(groupRequests(requests.filter((r) => r.status === 'done')).map((g) => g.id)).toEqual(['past']);
		expect(groupRequests([])).toEqual([]);
	});
});
