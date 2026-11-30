import { describe, expect, it } from 'vitest';
import { EXCERPT_CHARS, leadTerms, logChatLead } from './leads';

describe('chat leads', () => {
	it.each([
		['Who built this? Can I hire them?', ['who built this', 'hire']],
		['Could you build me an app like this for my business?', ['build me', 'app like this', 'for my business']],
		['Is Eire available for contract work?', ['eire', 'contract']],
		['How much for 20 windows on a two-story house?', []],
		['Can I book for next Tuesday morning?', []]
	])('finds interest in the builder, not bookings: %s', (question, terms) => {
		expect(leadTerms(question)).toEqual(terms);
	});

	it('writes one short line with the question only', () => {
		const lines: string[] = [];
		expect(logChatLead(`Who made this site?\n${'x'.repeat(400)}`, (l) => lines.push(l))).toBe(true);
		const line = JSON.parse(lines[0]);
		expect(line).toMatchObject({ component: 'chat-leads', site: 'LessPane', terms: ['who made this'] });
		expect(line.excerpt).toHaveLength(EXCERPT_CHARS);
		expect(line.excerpt).not.toContain('\n');
		expect(logChatLead('Do you clean skylights?', (l) => lines.push(l))).toBe(false);
		expect(lines).toHaveLength(1);
	});
});
