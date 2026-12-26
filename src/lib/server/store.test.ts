import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The request store's own rules, on the local file store in a throwaway folder: every request starts with a line
// of history, a change adds one, bookkeeping adds none, and the list is capped.

vi.mock('$app/env/private', () => ({ STORAGE: 'file' }));

const home = process.cwd();
let dir = '';
let store: typeof import('./store');

beforeAll(async () => {
	dir = await mkdtemp(path.join(os.tmpdir(), 'lesspane-store-'));
	process.chdir(dir); // store.ts resolves .data/ from the working folder when it loads
	store = await import('./store');
});
afterAll(async () => {
	process.chdir(home);
	await rm(dir, { recursive: true, force: true });
});

const input = {
	address: '1 Test St',
	zip: '21601',
	stories: 1 as const,
	window_count: 12,
	service_type: 'exterior' as const,
	add_ons: [],
	quoted_price: 120,
	preferred_date: '2030-01-08',
	preferred_window: 'morning' as const,
	name: 'Test Person',
	phone: '',
	email: 'test@example.com',
	notes: ''
};

describe('a request’s history', () => {
	it('starts with how the request arrived', async () => {
		const web = (await store.saveRequest(input)).record;
		expect(web.history).toHaveLength(1);
		expect(web.history![0]).toMatchObject({ by: 'customer', what: 'Requested on the website' });
		expect(Date.parse(web.history![0].at)).not.toBeNaN();

		const chat = (await store.saveRequest({ ...input, source: 'chat' })).record;
		expect(chat.history![0]).toMatchObject({ by: 'customer', what: "Requested through the site's chat" });

		const agent = (await store.saveRequest({ ...input, source: 'agent', agent_name: 'Claude, Anthropic', status: 'awaiting_customer' })).record;
		expect(agent.history![0]).toMatchObject({ by: 'agent', who: 'Claude, Anthropic' });
		expect(agent.history![0].what).toContain('waiting for the customer to confirm');

		const signedIn = (await store.saveRequest({ ...input, source: 'agent', agent_name: 'Claude, Anthropic', agent_verified: true, status: 'new' })).record;
		expect(signedIn.history![0]).toMatchObject({ by: 'agent', who: 'Claude, Anthropic' });
		expect(signedIn.history![0].what).toContain('no emailed confirmation needed');
	});

	it('gains a line for a status change, saved with the change itself', async () => {
		const { record } = await store.saveRequest(input);
		await store.setRequestStatus(record.id, 'confirmed', { by: 'owner', who: 'boss@example.com', what: 'Status changed from new to confirmed' });
		const r = (await store.getRequest(record.id))!;
		expect(r.status).toBe('confirmed');
		expect(r.history!.map((h) => h.by)).toEqual(['customer', 'owner']);
		expect(r.history![1].who).toBe('boss@example.com');
	});

	it('gains nothing for bookkeeping', async () => {
		const { record } = await store.saveRequest(input);
		await store.updateRequest(record.id, { calendar_event_id: 'evt-1' });
		const r = (await store.getRequest(record.id))!;
		expect(r.calendar_event_id).toBe('evt-1');
		expect(r.history).toHaveLength(1);
	});

	it('leaves out an unknown person rather than storing an empty name', async () => {
		const { record } = await store.saveRequest(input);
		await store.updateRequest(record.id, { status: 'done' }, { by: 'owner', who: undefined, what: 'Marked done on the crew page' });
		expect('who' in (await store.getRequest(record.id))!.history![1]).toBe(false);
	});

	it('keeps only the newest lines', async () => {
		const { record } = await store.saveRequest(input);
		for (let i = 0; i < store.HISTORY_MAX + 5; i++) await store.updateRequest(record.id, {}, { by: 'system', what: `change ${i}` });
		const h = (await store.getRequest(record.id))!.history!;
		expect(h).toHaveLength(store.HISTORY_MAX);
		expect(h[h.length - 1].what).toBe(`change ${store.HISTORY_MAX + 4}`);
	});
});
