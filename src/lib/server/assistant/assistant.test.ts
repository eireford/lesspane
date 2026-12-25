import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Content } from '@google/genai';

vi.mock('$app/env/private', () => ({ GEMINI_MODEL: undefined, GOOGLE_CLOUD_PROJECT: undefined }));

const saved: Record<string, unknown>[] = [];
vi.mock('../store.ts', () => ({
	saveRequest: vi.fn(async (input: Record<string, unknown>) => {
		saved.push(input);
		return { record: { ...input, id: 'id-1', created_at: '', status: 'new' }, manageToken: 'T'.repeat(32) };
	}),
	updateRequest: vi.fn(async () => {})
}));
vi.mock('../email.ts', () => ({ notifyNewRequest: vi.fn(async () => {}) }));
vi.mock('../calendar.ts', () => ({ syncEvent: vi.fn(async () => null) }));

const { answer, AssistantError, REFUSAL } = await import('./chat.ts');
const { runTool } = await import('./tools.ts');
const { ChatLimits, SharedLimits, clientIp } = await import('./limits.ts');
const { MemoryStore } = await import('../ops/store.ts');
const { systemInstruction } = await import('./knowledge.ts');
const { computeQuote } = await import('#lib/pricing.ts');

const ctx = () => ({ origin: 'https://lesspane.test', booked: false });
// 2026-11-19 is a Thursday; bookable days run from tomorrow to 60 days out.
const NOW = new Date('2026-11-19T15:00:00Z');

beforeEach(() => {
	saved.length = 0;
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

describe('estimate_price', () => {
	it('prices exactly as the quote screens do', async () => {
		const out = await runTool('estimate_price', { windows: 24, stories: 2, service: 'interior_exterior', addons: ['screens'] }, ctx());
		const expected = computeQuote({ windows: 24, stories: 2, service: 'interior_exterior', addons: ['screens'] });
		expect(out).toMatchObject({ ok: true, total: expected.total });
	});

	it('rejects a job the website would reject', async () => {
		const out = await runTool('estimate_price', { windows: 0, stories: 4, service: 'roof' }, ctx());
		expect(out.ok).toBe(false);
		expect(Object.keys(out.errors as object)).toEqual(expect.arrayContaining(['windows', 'stories', 'service']));
	});
});

describe('check_zip', () => {
	it('knows the service area', async () => {
		expect(await runTool('check_zip', { zip: '21801' }, ctx())).toMatchObject({ served: true });
		expect(await runTool('check_zip', { zip: '10001' }, ctx())).toMatchObject({ served: false });
		expect(await runTool('check_zip', { zip: 'abc' }, ctx())).toMatchObject({ ok: false });
	});
});

describe('book_appointment', () => {
	const booking = {
		windows: 20,
		stories: 2,
		service: 'exterior',
		preferred_date: '2026-11-24',
		preferred_window: 'morning',
		email: 'Pat@Example.com',
		notes: 'Gate code 1234'
	};

	it('saves with a server-computed price and returns the manage link', async () => {
		const out = await runTool('book_appointment', { ...booking, quoted_price: 1 }, ctx());
		expect(out).toMatchObject({ ok: true, manage_url: `https://lesspane.test/manage/${'T'.repeat(32)}` });
		expect(saved).toHaveLength(1);
		expect(saved[0]).toMatchObject({
			quoted_price: computeQuote({ windows: 20, stories: 2, service: 'exterior', addons: [] }).total,
			email: 'pat@example.com',
			notes: 'Booked through the chat assistant. Gate code 1234'
		});
	});

	it('refuses bad dates, unserved ZIPs and missing email without saving', async () => {
		const out = await runTool('book_appointment', { ...booking, preferred_date: '2026-11-19', zip: '10001', email: '' }, ctx());
		expect(out.ok).toBe(false);
		expect(Object.keys(out.errors as object)).toEqual(expect.arrayContaining(['preferredDate', 'zip', 'email']));
		expect(saved).toHaveLength(0);
	});

	it('books only once per reply', async () => {
		const c = ctx();
		await runTool('book_appointment', booking, c);
		expect(await runTool('book_appointment', booking, c)).toMatchObject({ ok: false });
		expect(saved).toHaveLength(1);
	});
});

describe('answer', () => {
	const allow = () => true;

	it('runs the tools the model asks for and returns its final text', async () => {
		const seen: Content[][] = [];
		const generate = vi.fn(async (contents: Content[]) => {
			seen.push(structuredClone(contents));
			if (seen.length === 1) {
				return { functionCalls: [{ id: 'c1', name: 'estimate_price', args: { windows: 12, stories: 1, service: 'exterior' } }] };
			}
			return { text: 'About **$150**.' };
		});
		const reply = await answer([{ role: 'user', text: 'Price for 12 windows?' }], { origin: 'x', allowModelCall: allow, generate });
		expect(reply).toBe('About **$150**.');
		const toolTurn = seen[1][2].parts?.[0].functionResponse;
		expect(toolTurn).toMatchObject({ id: 'c1', name: 'estimate_price', response: { ok: true } });
	});

	it('fails with AssistantError when the model errors, says nothing, or the daily limit is hit', async () => {
		const messages = [{ role: 'user' as const, text: 'Hi' }];
		await expect(
			answer(messages, { origin: 'x', allowModelCall: allow, generate: async () => Promise.reject(new Error('down')) })
		).rejects.toBeInstanceOf(AssistantError);
		await expect(answer(messages, { origin: 'x', allowModelCall: allow, generate: async () => ({ text: ' ' }) })).rejects.toBeInstanceOf(
			AssistantError
		);
		await expect(
			answer(messages, { origin: 'x', allowModelCall: () => false, generate: async () => ({ text: 'Hi' }) })
		).rejects.toMatchObject({ reason: 'daily_limit' });
	});

	it('answers a safety-blocked question or reply with the refusal, not an error', async () => {
		// Found by ai-evals' standard suite: a blocked reply used to reach the customer as HTTP 503.
		const messages = [{ role: 'user' as const, text: 'Hi' }];
		for (const blocked of ['SAFETY', 'PROHIBITED_CONTENT']) {
			await expect(answer(messages, { origin: 'x', allowModelCall: allow, generate: async () => ({ blocked }) })).resolves.toBe(REFUSAL);
		}
	});

	it('stops a model that keeps calling tools', async () => {
		const generate = async () => ({ functionCalls: [{ name: 'check_zip', args: { zip: '21801' } }] });
		await expect(answer([{ role: 'user', text: 'Hi' }], { origin: 'x', allowModelCall: allow, generate })).rejects.toBeInstanceOf(
			AssistantError
		);
	});
});

describe('knowledge', () => {
	it('gives the model today, the bookable range and the real prices', () => {
		const text = systemInstruction(NOW);
		expect(text).toContain('Today is Thursday, November 19, 2026');
		expect(text).toContain('(2026-11-20) to');
		expect(text).toContain('$7');
		expect(text).toContain('DEMO MODE');
		expect(text).toContain('Times: Morning (8am–12pm) and Afternoon (12pm–5pm).');
		expect(text).not.toMatch(/\$\{|undefined|NaN/);
	});
});

describe('limits shared across instances', () => {
	const t = Date.UTC(2026, 11, 24, 12, 0, 30);

	it('two instances together allow what one would', async () => {
		const store = new MemoryStore();
		const a = new SharedLimits('chat', 2, 3, () => store);
		const b = new SharedLimits('chat', 2, 3, () => store);
		expect([await a.allowRequest('1.1.1.1', t), await b.allowRequest('1.1.1.1', t), await a.allowRequest('1.1.1.1', t)]).toEqual([true, true, false]);
		expect(await b.allowRequest('2.2.2.2', t)).toBe(true); // another visitor
		expect(await b.allowRequest('1.1.1.1', t + 60_000)).toBe(true); // the next minute
		expect([await a.allowModelCall(t), await b.allowModelCall(t), await a.allowModelCall(t), await b.allowModelCall(t)]).toEqual([true, true, true, false]);
		expect(await a.allowModelCall(t + 86_400_000)).toBe(true); // the next day
	});

	it('counts the chat and the agents’ API apart', async () => {
		const store = new MemoryStore();
		const chat = new SharedLimits('chat', 1, 1, () => store);
		const agents = new SharedLimits('agents', 1, Number.POSITIVE_INFINITY, () => store);
		expect(await chat.allowRequest('1.1.1.1', t)).toBe(true);
		expect(await agents.allowRequest('1.1.1.1', t)).toBe(true);
		expect(await chat.allowRequest('1.1.1.1', t)).toBe(false);
		expect(await agents.allowModelCall(t)).toBe(true); // no daily cap: nothing to count
	});

	it('never stores an address', async () => {
		const keys: string[] = [];
		const store = new MemoryStore();
		const take = store.take.bind(store);
		store.take = (key, ...rest) => (keys.push(key), take(key, ...rest));
		await new SharedLimits('chat', 5, 5, () => store).allowRequest('203.0.113.77', t);
		expect(keys).toHaveLength(1);
		expect(keys[0]).not.toContain('203.0.113.77');
		expect(keys[0]).toMatch(/^2026-12-24T12:00_chat_[0-9a-f]{20}$/);
	});

	it('falls back to its own count when the store fails, and still limits', async () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = { take: async () => Promise.reject(new Error('firestore down')) } as unknown as InstanceType<typeof MemoryStore>;
		const limits = new SharedLimits('chat', 2, 1, () => broken);
		expect([await limits.allowRequest('1.1.1.1', t), await limits.allowRequest('1.1.1.1', t), await limits.allowRequest('1.1.1.1', t)]).toEqual([true, true, false]);
		expect([await limits.allowModelCall(t), await limits.allowModelCall(t)]).toEqual([true, false]);
		spy.mockRestore();
	});
});

describe('what is logged for each model call', () => {
	it('is one record per call with the same trace, the tool names and the tokens, and none of the words', async () => {
		const secret = 'My gate code is 4471 and I live at 9 Private Lane';
		const logged: Record<string, unknown>[] = [];
		let n = 0;
		const generate = async () =>
			++n === 1
				? { functionCalls: [{ id: 'c1', name: 'estimate_price', args: { windows: 12, stories: 1, service: 'exterior', addons: [] } }], usage: { input_tokens: 800, output_tokens: 20 } }
				: { text: 'That would be $120. SECRET-ANSWER', usage: { input_tokens: 950, output_tokens: 15, thinking_tokens: 4 } };
		await answer([{ role: 'user', text: secret }], { origin: 'x', allowModelCall: () => true, generate, trace: 'f'.repeat(32), log: (c) => void logged.push(c) });

		expect(logged.map((c) => [c.round, c.outcome, c.trace])).toEqual([
			[1, 'tools', 'f'.repeat(32)],
			[2, 'answer', 'f'.repeat(32)]
		]);
		expect(logged[0]).toMatchObject({ assistant: 'chat', tools: ['estimate_price'], input_tokens: 800, output_tokens: 20 });
		expect(logged[1]).toMatchObject({ input_tokens: 950, thinking_tokens: 4 });
		expect(typeof logged[0].ms).toBe('number');
		expect(JSON.stringify(logged)).not.toMatch(/gate code|4471|Private Lane|SECRET-ANSWER|\$120|"windows"/);
	});

	it('records a failed call and a blocked one', async () => {
		const logged: Record<string, unknown>[] = [];
		const log = (c: Record<string, unknown>) => void logged.push(c);
		const messages = [{ role: 'user' as const, text: 'Hi' }];
		const quiet = [vi.spyOn(console, 'error').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {})];
		await answer(messages, { origin: 'x', allowModelCall: () => true, generate: async () => Promise.reject(new Error('down')), log }).catch(() => {});
		await answer(messages, { origin: 'x', allowModelCall: () => true, generate: async () => ({ blocked: 'SAFETY' }), log });
		quiet.forEach((q) => q.mockRestore());
		expect(logged.map((c) => c.outcome)).toEqual(['error', 'blocked']);
	});
});

describe('limits', () => {
	it('limits each address per minute and the instance per day', () => {
		const limits = new ChatLimits(2, 2);
		const t = Date.UTC(2026, 10, 19, 12, 0, 30);
		expect([1, 2, 3].map(() => limits.allowRequest('1.1.1.1', t))).toEqual([true, true, false]);
		expect(limits.allowRequest('2.2.2.2', t)).toBe(true);
		expect(limits.allowRequest('1.1.1.1', t + 60_000)).toBe(true);
		expect([1, 2, 3].map(() => limits.allowModelCall(t))).toEqual([true, true, false]);
		expect(limits.allowModelCall(t + 12 * 3600_000)).toBe(true);
	});

	it('trusts only the last X-Forwarded-For entry', () => {
		const req = (xff?: string) => new Request('https://x/', { headers: xff ? { 'x-forwarded-for': xff } : {} });
		expect(clientIp(req('10.0.0.1, 203.0.113.9'), () => 'socket')).toBe('203.0.113.9');
		expect(clientIp(req(), () => 'socket')).toBe('socket');
	});
});
