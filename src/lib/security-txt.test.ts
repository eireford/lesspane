import { describe, expect, it } from 'vitest';
import { business } from './config.ts';
import { securityTxt } from './security-txt.ts';

describe('security.txt', () => {
	const now = new Date('2026-12-24T12:00:00.123Z');
	const text = securityTxt('https://lesspane.com', now);
	const field = (name: string) => text.split('\n').find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);

	it('has the two fields RFC 9116 requires', () => {
		expect(field('Contact')).toBe(`mailto:${business.contactEmail}`);
		expect(field('Expires')).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
	});

	it('expires in the future and in under a year', () => {
		const days = (Date.parse(field('Expires')!) - now.getTime()) / 86_400_000;
		expect(days).toBeGreaterThan(30);
		expect(days).toBeLessThan(365);
	});

	it('names its own address on the site it is served from', () => {
		expect(field('Canonical')).toBe('https://lesspane.com/.well-known/security.txt');
		expect(securityTxt('https://staging.example', now)).toContain('Canonical: https://staging.example/');
		expect(securityTxt('https://staging.example', now)).toContain('Policy: https://staging.example/trust#reporting');
	});
});
