import { describe, expect, it } from 'vitest';
import { computeQuote } from '#lib/pricing.ts';
import { sampleRequests } from './demo';
import {
	agentRequestCheck,
	changeEmails,
	customerConfirmation,
	ownerAgentDeclined,
	ownerAgentPending,
	ownerAlert,
	ownerSendFailure,
	ownerTestEmail
} from './messages';

describe('owner view samples', () => {
	const now = new Date('2026-11-24T15:00:00Z');
	const requests = sampleRequests(now);

	it('are priced by the real pricing code', () => {
		for (const r of requests) {
			const quote = computeQuote({ windows: r.window_count, stories: r.stories, service: r.service_type, addons: r.add_ons });
			expect(r.quoted_price).toBe(quote.total);
		}
	});

	it('are newest first, with visit days counted from today', () => {
		const times = requests.map((r) => r.created_at);
		expect([...times].sort().reverse()).toEqual(times);
		expect(requests.map((r) => r.preferred_date)).toContain('2026-11-27');
	});

	it('use only fictional contact details', () => {
		for (const r of requests) {
			expect(r.email).toMatch(/@example\.com$/);
			if (r.phone) expect(r.phone).toMatch(/^\(410\) 555-01\d\d$/);
		}
	});

	it('cover every status, and requests from outside AI agents', () => {
		expect(new Set(requests.map((r) => r.status))).toEqual(new Set(['awaiting_customer', 'new', 'confirmed', 'done', 'cancelled']));
		expect(requests.filter((r) => r.source === 'agent').map((r) => r.agent_name)).toEqual(['ChatGPT, OpenAI', 'Claude, Anthropic']);
	});
});

describe('email messages', () => {
	const samples = sampleRequests(new Date('2026-11-24T15:00:00Z'));
	const r = samples.find((x) => x.source === 'web')!;
	const byAgent = samples.find((x) => x.source === 'agent' && x.status === 'confirmed')!;

	it('give the customer their manage link and the owner a reply-to the customer', () => {
		expect(customerConfirmation(r, 'https://lesspane.com', 'tok').text).toContain('https://lesspane.com/manage/tok');
		const alert = ownerAlert(r, 'https://lesspane.com', 'owner@example.com');
		expect(alert).toMatchObject({ to: 'owner@example.com', replyTo: r.email });
		expect(alert.subject).toBe(`New request: $${r.quoted_price} on ${r.preferred_date}`);
	});

	it('tell the owner when an AI agent made the request, and to check by phone', () => {
		const alert = ownerAlert(byAgent, 'https://lesspane.com', 'owner@example.com');
		expect(alert.subject).toMatch(/^New request \(AI agent\): /);
		expect(alert.text).toContain('Booked by an AI agent (Claude, Anthropic)');
		expect(alert.text).toContain(`Call ${byAgent.phone} to check`);
		expect(alert.text).toContain('Notes (written by the agent)');
	});

	it('for a signed-in agent: the customer hears which assistant asked and how to undo it; the owner hears no confirmation was asked for', () => {
		const signedIn = { ...byAgent, status: 'new' as const, agent_verified: true, confirm_hash: undefined };
		const m = customerConfirmation(signedIn, 'https://lesspane.com', 'tok');
		expect(m.text).toContain('Your AI assistant (Claude, Anthropic), which you signed in from this address');
		expect(m.text).toContain('https://lesspane.com/manage/tok');
		expect(m.text).toContain("Didn't ask for this?");
		expect(m.text).not.toContain('/confirm/');
		const alert = ownerAlert(signedIn, 'https://lesspane.com', 'owner@example.com');
		expect(alert.text).toContain('No confirmation email was asked for');
		expect(alert.text).toContain('to check before confirming');
		// One that the customer confirmed by email keeps the old sentence, signed in or not.
		const confirmed = ownerAlert({ ...signedIn, confirm_hash: 'h' }, 'https://lesspane.com', 'owner@example.com');
		expect(confirmed.text).toContain('who confirmed it from their email');
		// A website request says nothing about assistants.
		expect(customerConfirmation(r, 'https://lesspane.com', 'tok').text).not.toContain('assistant');
	});

	it('ask the customer to confirm an agent’s request, with both links', () => {
		const m = agentRequestCheck(byAgent, 'https://lesspane.com', 'C'.repeat(32), 'M'.repeat(32));
		expect(m.subject).toMatch(/^Please confirm: /);
		expect(m.text).toContain(`https://lesspane.com/confirm/${'C'.repeat(32)}`);
		expect(m.text).toContain(`https://lesspane.com/manage/${'M'.repeat(32)}`);
		expect(m.text).toContain('Claude, Anthropic');
	});

	it('tell the owner about a change only when there is an owner address', () => {
		expect(changeEmails(r, 'https://lesspane.com', 'cancelled')).toHaveLength(1);
		const [, owner] = changeEmails(r, 'https://lesspane.com', 'rescheduled', 'owner@example.com');
		expect(owner.subject).toMatch(/^Rescheduled by customer: /);
	});

	it('give the owner a heads-up when an agent asks, and say when the customer declines', () => {
		const pending = ownerAgentPending(byAgent, 'https://lesspane.com', 'owner@example.com');
		expect(pending.subject).toMatch(/^AI agent order, waiting for the customer: \$[\d,.]+ on \d{4}-\d{2}-\d{2}$/);
		expect(pending.subject).toContain(byAgent.preferred_date);
		expect(pending.text).toContain('Claude, Anthropic');
		expect(pending.text).toContain('Nothing to do yet');
		const declined = ownerAgentDeclined(byAgent, 'https://lesspane.com', 'owner@example.com');
		expect(declined.subject).toMatch(/^Declined by customer: an AI agent's order/);
		expect(declined.text).toContain('says they didn');
	});

	it('report a failed customer email to the owner, without the customer’s confirm link', () => {
		const check = agentRequestCheck(byAgent, 'https://lesspane.com', 'C'.repeat(32), 'M'.repeat(32));
		const alert = ownerSendFailure(check, 'owner@example.com', 'Gmail said 503');
		expect(alert).toMatchObject({ to: 'owner@example.com', subject: `FAILED: email to ${check.to} not sent` });
		expect(alert.text).toContain('Gmail said 503');
		expect(alert.text).not.toContain('C'.repeat(32));
		expect(alert.text).toContain('/confirm/(withheld: only the customer can confirm)');
	});

	it('label a test email clearly, for the owner only', () => {
		const t = ownerTestEmail('20261129-ab12', 'https://lesspane.com', 'owner@example.com', 'agent@x.iam.gserviceaccount.com', '2026-11-29T20:00:00Z');
		expect(t).toMatchObject({ to: 'owner@example.com', subject: 'TEST 20261129-ab12: email check' });
		expect(t.text).toContain('Nothing to do');
	});
});
