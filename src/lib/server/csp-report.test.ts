import { describe, expect, it } from 'vitest';
import { blockedOf, makeLimiter, pageOf, parseCspReports, MAX_BODY_BYTES } from '#lib/server/csp-report.ts';

const legacy = (r: object) => JSON.stringify({ 'csp-report': r })

describe('CSP violation reports', () => {
	it('reads the report-uri format', () => {
		const body = legacy({
			'document-uri': 'https://lesspane.com/demos/chat?q=secret#x',
			'violated-directive': 'script-src-elem',
			'effective-directive': 'script-src-elem',
			'blocked-uri': 'https://evil.example/x.js?token=abc',
		})
		expect(parseCspReports(body)).toEqual([{ page: '/demos/chat', directive: 'script-src-elem', blocked: 'https://evil.example' }])
	})

	it('reads the Reporting API format and skips other report types', () => {
		const body = JSON.stringify([
			{ type: 'deprecation', body: { id: 'x' } },
			{ type: 'csp-violation', body: { documentURL: 'https://lesspane.com/', effectiveDirective: 'connect-src', blockedURL: 'wss://socket.example:8443/a' } },
		])
		expect(parseCspReports(body)).toEqual([{ page: '/', directive: 'connect-src', blocked: 'wss://socket.example:8443' }])
	})

	it('falls back to the violated directive when there is no effective one', () => {
		const body = legacy({ 'document-uri': 'https://lesspane.com/', 'violated-directive': "img-src 'self' data:", 'blocked-uri': 'data' })
		expect(parseCspReports(body)).toEqual([{ page: '/', directive: 'img-src', blocked: 'data' }])
	})

	it('drops reports caused by browser extensions', () => {
		expect(parseCspReports(legacy({ 'document-uri': 'https://lesspane.com/', 'blocked-uri': 'chrome-extension://abc/x.js' }))).toEqual([])
		expect(parseCspReports(legacy({ 'document-uri': 'https://lesspane.com/', 'blocked-uri': 'inline', 'source-file': 'moz-extension://abc/y.js' }))).toEqual([])
	})

	it('masks token-like path segments and keeps only what was blocked, not its address', () => {
		expect(pageOf('https://lesspane.com/manage/Zq3xY8kP2mN7vB4cR9tW?x=1')).toBe('/manage/:token')
		expect(pageOf('not a url')).toBe('?')
		// lesspane's confirm links: <payload>.<signature>, base64url.
		expect(pageOf('https://lesspane.com/confirm/eyJpZCI6IjEyMyJ9.Qm9va2luZ1NpZ25hdHVyZQ')).toBe('/confirm/:token')
		// Long page names are not tokens.
		expect(pageOf('https://wedocompute.com/prototype-rescue')).toBe('/prototype-rescue')
		expect(pageOf('https://wedocompute.com/tech-support/policies')).toBe('/tech-support/policies')
		expect(blockedOf('')).toBe('inline')
		expect(blockedOf('eval')).toBe('eval')
		expect(blockedOf('http://tracker.example/pixel?id=me')).toBe('http://tracker.example')
		expect(blockedOf('filesystem:abc')).toBe('filesystem:')
	})

	it('ignores junk, oversized bodies, and caps how many come from one body', () => {
		expect(parseCspReports('not json')).toEqual([])
		expect(parseCspReports('null')).toEqual([])
		expect(parseCspReports('{}')).toEqual([])
		expect(parseCspReports('x'.repeat(MAX_BODY_BYTES + 1))).toEqual([])
		const many = JSON.stringify(Array.from({ length: 50 }, () => ({ type: 'csp-violation', body: { documentURL: 'https://lesspane.com/', effectiveDirective: 'img-src', blockedURL: 'https://a.example/' } })))
		expect(parseCspReports(many)).toHaveLength(10)
	})

	it('limits log lines per minute', () => {
		let t = 0
		const allow = makeLimiter(2, () => t)
		expect([allow(), allow(), allow()]).toEqual([true, true, false])
		t = 60_000
		expect(allow()).toBe(true)
	})
})
