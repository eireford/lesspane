import { beforeEach, describe, expect, it, vi } from 'vitest';

// Limit alerts: one email per limit per UTC day, a log line every time, never the visitor's address.

vi.mock('$app/env/private', () => ({ OWNER_EMAIL: 'owner@example.com', STORAGE: undefined }));

const emails: { name: string; detail: string }[] = [];
vi.mock('./email.ts', () => ({
	notifyOwnerOfLimit: async (limit: { name: string }, detail: string) => {
		emails.push({ name: limit.name, detail });
	}
}));
vi.mock('./store.ts', () => ({ db: async () => { throw new Error('not in tests'); } }));

const { limitReached, limitInfo, resetAlertsForTests } = await import('./alerts.ts');
const { ownerLimitReached } = await import('./messages.ts');

beforeEach(() => {
	emails.length = 0;
	resetAlertsForTests();
});

describe('limit alerts', () => {
	it('emails the first hit of a day and only logs the rest', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		await limitReached('chat-per-minute');
		await limitReached('chat-per-minute');
		expect(emails).toEqual([{ name: 'chat assistant, messages per visitor', detail: '' }]);
		const events = log.mock.calls.map((c) => JSON.parse(String(c[0])));
		expect(events.map((e) => [e.component, e.kind, e.first_today])).toEqual([
			['limit-events', 'chat-per-minute', true],
			['limit-events', 'chat-per-minute', false]
		]);
		log.mockRestore();
	});

	it('emails each limit once', async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		await limitReached('chat-daily');
		await limitReached('agents-per-minute');
		await limitReached('open-requests-per-email', '3 open requests for one address');
		expect(emails.map((e) => e.name)).toHaveLength(3);
	});

	it('says what the limit is set to and where to change it', () => {
		const email = ownerLimitReached(limitInfo('agents-per-minute'), '', 'owner@example.com', new Date('2026-12-04T15:30:00Z'));
		expect(email.subject).toBe('Limit reached: AI agents (MCP and API), requests per visitor');
		expect(email.text).toContain('20 a minute per IP');
		expect(email.text).toContain('agents.requestsPerMinute in src/lib/config.ts');
		expect(email.text).toContain('15:30 UTC on 2026-12-04');
	});

	it('never throws, even when the email fails', async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		vi.spyOn(console, 'error').mockImplementation(() => {});
		emails.push = () => { throw new Error('mail down'); };
		await expect(limitReached('ops-site-runs')).resolves.toBeUndefined();
	});
});
