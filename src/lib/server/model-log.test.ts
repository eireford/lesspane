import { describe, expect, it } from 'vitest';
import { modelCallLine, traceId } from './model-log.ts';

describe('the trace id', () => {
	it('is Google’s own when Cloud Run sends one', () => {
		const request = new Request('https://lesspane.test/api/chat', { headers: { 'x-cloud-trace-context': '105445AA7843BC8BF206B12000100000/1;o=1' } });
		expect(traceId(request)).toBe('105445aa7843bc8bf206b12000100000');
	});

	it('is a new random one otherwise, never something a visitor typed', () => {
		const forged = new Request('https://lesspane.test/api/chat', { headers: { 'x-cloud-trace-context': '<script>alert(1)</script>/1' } });
		for (const id of [traceId(), traceId(forged), traceId(new Request('https://lesspane.test/'))]) expect(id).toMatch(/^[0-9a-f]{32}$/);
		expect(traceId()).not.toBe(traceId());
	});
});

describe('a model call’s log line', () => {
	const call = { assistant: 'chat' as const, model: 'gemini-test', trace: 'a'.repeat(32), round: 2, outcome: 'tools' as const, tools: ['estimate_price'], ms: 412, input_tokens: 900, output_tokens: 31 };

	it('is one JSON line Cloud Logging can group by trace', () => {
		const line = modelCallLine(call, 'lesspane');
		expect(line).not.toContain('\n');
		expect(JSON.parse(line)).toMatchObject({
			severity: 'INFO',
			component: 'model-calls',
			'logging.googleapis.com/trace': `projects/lesspane/traces/${'a'.repeat(32)}`,
			assistant: 'chat',
			round: 2,
			tools: ['estimate_price'],
			input_tokens: 900
		});
	});

	it('marks a failed call as an error, and leaves the trace field out with no project', () => {
		const parsed = JSON.parse(modelCallLine({ ...call, outcome: 'error', tools: undefined }));
		expect(parsed.severity).toBe('ERROR');
		expect('logging.googleapis.com/trace' in parsed).toBe(false);
	});
});
