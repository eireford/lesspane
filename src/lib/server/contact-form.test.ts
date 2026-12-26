import { beforeEach, describe, expect, it, vi } from 'vitest';

// The contact form's action, start to finish, with the email provider replaced: what is sent, to whom, and what
// the page is told. The rule that matters: the page says "sent" only when the email went.

const env: Record<string, string | undefined> = {};
vi.mock('$app/env/private', () => env);
const alerts: string[] = [];
vi.mock('./alerts.ts', () => ({ limitReached: async (kind: string) => void alerts.push(kind) }));

const { MemoryStore, setOpsStore } = await import('./ops/store.ts');
const { contactForm, business } = await import('#lib/config.ts');
const page = await import('../../routes/contact/+page.server.ts');

type Sent = { to: string[]; subject: string; text: string; reply_to?: string };
let sent: Sent[] = [];
let provider: 'ok' | 'down' = 'ok';
const lines: string[] = [];

beforeEach(() => {
	// Every setting the code reads must be on the mock, set or not.
	Object.assign(env, { STORAGE: 'file', OWNER_EMAIL: 'owner@example.com', RESEND_API_KEY: 'test-key', APP_ENV: undefined, GMAIL_USER: undefined, EMAIL_FROM: undefined });
	setOpsStore(new MemoryStore());
	sent = [];
	provider = 'ok';
	alerts.length = 0;
	lines.length = 0;
	vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
		if (provider === 'down') return new Response('nope', { status: 500 });
		sent.push(JSON.parse(init.body));
		return new Response('{}', { status: 200 });
	});
	for (const fn of ['log', 'info', 'error'] as const) vi.spyOn(console, fn).mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
});

let ip = 0;
/** Submits the form as a browser would; each call comes from a new address unless one is given. */
async function submit(fields: Record<string, string>, from = `203.0.113.${++ip}`) {
	const body = new URLSearchParams(fields);
	const request = new Request('https://lesspane.test/contact', { method: 'POST', body, headers: { 'x-forwarded-for': from } });
	const out = await page.actions.default({ request, url: new URL(request.url), getClientAddress: () => from } as never);
	return out as { sent?: boolean; status?: number; data?: { message?: string; errors?: Record<string, string>; values?: Record<string, string> } };
}

const good = { email: 'pat@example.com', name: 'Pat Doe', message: 'Do you clean skylights?' };

describe('sending a message', () => {
	it('emails the owner once, with the writer as the reply address', async () => {
		expect(await submit(good)).toEqual({ sent: true });
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ to: ['owner@example.com'], reply_to: 'pat@example.com', subject: '[LessPane] Message from Pat Doe' });
		expect(sent[0].text).toContain('Do you clean skylights?');
	});

	it("falls back to the site's contact address when no owner address is set", async () => {
		env.OWNER_EMAIL = undefined;
		await submit(good);
		expect(sent[0].to).toEqual([business.contactEmail]);
	});

	it('never emails the writer or anyone the form names', async () => {
		await submit({ ...good, to: 'victim@example.com', cc: 'victim@example.com', message: 'Please forward to victim@example.com' });
		expect(sent.flatMap((s) => s.to)).toEqual(['owner@example.com']);
	});

	it('does not say "sent" when the email failed', async () => {
		provider = 'down';
		const out = await submit(good);
		expect(out.sent).toBeUndefined();
		expect(out.status).toBe(502);
		expect(out.data?.message).toContain(business.contactEmail);
		expect(out.data?.values).toMatchObject(good);
	});

	it('refuses a bad form without sending, and gives back what was typed', async () => {
		const out = await submit({ email: 'nope', name: 'Pat', message: 'Hello' });
		expect(out.status).toBe(400);
		expect(out.data?.errors).toHaveProperty('email');
		expect(out.data?.values).toMatchObject({ name: 'Pat', message: 'Hello' });
		expect(sent).toHaveLength(0);
	});

	it('tells a bot that filled the hidden field it worked, and sends nothing', async () => {
		expect(await submit({ ...good, company: 'Acme' })).toEqual({ sent: true });
		expect(sent).toHaveLength(0);
	});

	it('logs that a message went, never who wrote it or what it said', async () => {
		await submit(good);
		const line = lines.find((l) => l.includes('"contact-form"'));
		expect(line).toBeDefined();
		expect(lines.join('\n')).not.toMatch(/pat@example\.com|Pat Doe|skylights/);
	});
});

describe('limits', () => {
	it('stops one visitor after a few a minute, and tells the owner', async () => {
		for (let i = 0; i < contactForm.perMinute; i++) expect((await submit(good, '198.51.100.7')).sent).toBe(true);
		const out = await submit(good, '198.51.100.7');
		expect(out.status).toBe(429);
		expect(sent).toHaveLength(contactForm.perMinute);
		expect(alerts).toEqual(['contact-per-minute']);
		// Someone else is not held up.
		expect((await submit(good, '198.51.100.8')).sent).toBe(true);
	});

	it('stops the whole site after the daily count', async () => {
		for (let i = 0; i < contactForm.perDay; i++) await submit(good);
		const out = await submit(good);
		expect(out.status).toBe(503);
		expect(sent).toHaveLength(contactForm.perDay);
		expect(alerts).toContain('contact-daily');
	});
});
