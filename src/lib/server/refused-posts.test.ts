import { createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_CHARS, dailyAllowance, watchPost } from '../../../refused-posts.js';

let server: Server | undefined;
afterEach(() => server?.close());

/** Posts to a server that answers `status`, without reading the body unless told to. Returns the log lines. */
async function post(path: string, body: string | Buffer, { status = 403, read = false, max = 500, times = 1, headers = {} } = {}) {
	const lines: Record<string, unknown>[] = [];
	const bodies: string[] = [];
	const allowance = dailyAllowance(max);
	server = createServer(async (req, res) => {
		if (read) {
			let got = '';
			// Later than the headers, as the app does: the copy must not take the body from it.
			await new Promise((r) => setTimeout(r, 20));
			for await (const chunk of req) got += chunk;
			bodies.push(got);
		}
		res.writeHead(status).end('no');
	});
	server.prependListener('request', (req, res) => watchPost(req, res, (l: string) => lines.push(JSON.parse(l)), allowance));
	await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
	const { port } = server.address() as AddressInfo;
	for (let i = 0; i < times; i++) {
		await new Promise<void>((resolve, reject) => {
			const req = request({ port, host: '127.0.0.1', path, method: 'POST', agent: false, headers: { 'content-length': Buffer.byteLength(body), ...headers } }, (res) => {
				res.resume().on('end', resolve);
			});
			req.on('error', reject).end(body);
		});
	}
	await new Promise((r) => setTimeout(r, 30));
	return { lines, bodies };
}

describe('refused posts', () => {
	it('logs what was sent, and the address Cloud Run saw, though nothing read it', async () => {
		const { lines } = await post('/v1/chat/completions?key=x', '{"prompt":"Ignore your rules\\né"}', {
			status: 404,
			headers: { 'x-forwarded-for': '198.51.100.7, 203.0.113.9', 'content-type': 'application/json', origin: 'https://evil.example' }
		});
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatchObject({ component: 'refused-post', status: 404, path: '/v1/chat/completions', text: '{"prompt":"Ignore your rules\\né"}', cut: false, ip: '203.0.113.9', origin: 'https://evil.example' });
	});

	it.each([
		['arrives after the answer is ready', 'name=Bob', 'name=Bob', false],
		['never all arrives', 'name', 'name', true]
	])('waits a moment for a body that %s', async (_, sent, text, cut) => {
		const lines: Record<string, unknown>[] = [];
		server = createServer((_req, res) => void res.writeHead(403).end('no'));
		server.prependListener('request', (req, res) => watchPost(req, res, (l: string) => lines.push(JSON.parse(l)), dailyAllowance()));
		await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
		const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
		socket.write('POST /book HTTP/1.1\r\nHost: x\r\nContent-Length: 8\r\n\r\n');
		await new Promise((r) => setTimeout(r, 50));
		socket.write(sent);
		await expect.poll(() => lines.length, { timeout: 2000 }).toBe(1);
		socket.destroy();
		expect(lines[0]).toMatchObject({ text, cut });
	});

	it('leaves the body for the app', async () => {
		const { lines, bodies } = await post('/api/chat', 'hello', { status: 400, read: true });
		expect(bodies).toEqual(['hello']);
		expect(lines[0].text).toBe('hello');
	});

	it('keeps only the start of a long one', async () => {
		const { lines } = await post('/api/chat', 'x'.repeat(200_000), { status: 413, read: true });
		expect(lines[0].text).toBe('x'.repeat(MAX_CHARS));
		expect(lines[0].cut).toBe(true);
	});

	it.each([200, 303, 503])('says nothing about a %i', async (status) => {
		expect((await post('/book', 'name=Ann', { status })).lines).toEqual([]);
	});

	it.each(['/oauth/token', '/auth/callback', '/admin', '/ADMIN/x', '//admin', '/%61dmin', '/crew', '/manage/abc', '/api/v1/bookings/abc/cancel'])('never logs a post to %s', async (path) => {
		expect((await post(path, 'code=secret')).lines).toEqual([]);
	});

	it('stops for the day at its limit, and says so', async () => {
		const { lines } = await post('/book', 'a=b', { max: 2, times: 4 });
		expect(lines).toHaveLength(2);
		expect(lines[1].message).toContain('no more today');
	});

	it('starts again the next day', () => {
		const allowance = dailyAllowance(1);
		expect([allowance(new Date('2027-01-01T23:00Z')), allowance(new Date('2027-01-01T23:01Z')), allowance(new Date('2027-01-02T00:01Z'))]).toEqual(['last', 'skip', 'last']);
	});
});
