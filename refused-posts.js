// What was in a post this site turned away: one `refused-post` log line each (Eire, 2027-01-01: "i want the AI prompts
// used during attacks or probes", without the logs getting expensive). A question an assistant answers is logged by
// src/lib/server/chat-log.ts; this is for the ones refused first (too many, too long, another site's page, an address
// that doesn't exist). Some are refused by SvelteKit before any hook runs, so server.js watches from outside it.
//
// The cost is bounded: the first MAX_CHARS of each, and at most MAX_LINES a day from one instance. Left out: paths
// where a post carries a secret (sign-in codes, tokens, a booking's private link) and the owner's pages. Google's log
// keeps a line 30 days. /privacy and /trust say all this: change them together. wedocompute-com and eireford-com
// write the same line; the hub's `scripts/chat-log.py --refused` reads all three.

export const MAX_CHARS = 4000;
export const MAX_LINES = 500;
const WAIT_MS = 500;
const PRIVATE = /^\/(admin|auth|oauth|crew|manage|csp-report|api\/v1\/bookings)(\/|$)/;

/** One line a refusal, until the day's share is used up; the last line says so. */
export function dailyAllowance(max = MAX_LINES) {
	let day = '';
	let used = 0;
	return (now = new Date()) => {
		const today = now.toISOString().slice(0, 10);
		if (today !== day) [day, used] = [today, 0];
		used++;
		return used < max ? 'write' : used === max ? 'last' : 'skip';
	};
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {(line: string) => void} write
 * @param {ReturnType<typeof dailyAllowance>} allowance
 */
export function watchPost(req, res, write, allowance) {
	if (req.method !== 'POST') return;
	let path;
	try {
		path = decodeURIComponent(new URL(req.url?.startsWith('/') ? `http://x${req.url}` : (req.url ?? '')).pathname);
	} catch {
		return;
	}
	if (PRIVATE.test(path.replace(/\/{2,}/g, '/').toLowerCase())) return;

	// Copy the body as it arrives from the network. A 'data' listener would start the stream early and could take the
	// body from the app; push() is called whether or not anything ever reads it.
	/** @type {Buffer[]} */
	const chunks = [];
	let size = 0;
	let arrived = () => {};
	const declared = Number(req.headers['content-length']);
	const push = req.push;
	req.push = function (chunk, encoding) {
		// Four bytes a character at most in UTF-8.
		if (chunk && size < MAX_CHARS * 4) {
			const bytes = Buffer.from(chunk);
			chunks.push(bytes.subarray(0, MAX_CHARS * 4 - size));
			size += bytes.length;
		}
		if (!chunk || size >= MAX_CHARS * 4) arrived();
		return push.call(this, chunk, encoding);
	};

	// SvelteKit can refuse a post on its headers alone, and Node drops whatever arrives after the answer is finished. So
	// a refusal waits for the body it is about to log, for at most WAIT_MS.
	const end = res.end;
	res.end = /** @type {typeof res.end} */ (
		function (/** @type {any[]} */ ...args) {
			const coming = declared ? size < Math.min(declared, MAX_CHARS * 4) : 'transfer-encoding' in req.headers && !req.complete;
			if (res.statusCode < 400 || res.statusCode > 499 || !coming || req.destroyed) return Reflect.apply(end, res, args);
			const finish = () => {
				clearTimeout(timer);
				arrived = () => {};
				Reflect.apply(end, res, args);
			};
			const timer = setTimeout(finish, WAIT_MS);
			arrived = finish;
			return res;
		}
	);

	res.once('close', () => {
		try {
			if (res.statusCode < 400 || res.statusCode > 499 || !size) return;
			const turn = allowance();
			if (turn === 'skip') return;
			const whole = Buffer.concat(chunks).toString('utf8');
			const trace = String(req.headers['x-cloud-trace-context'] ?? '').split('/')[0];
			write(
				JSON.stringify({
					severity: 'INFO',
					message: `refused post on LessPane: ${res.statusCode}${turn === 'last' ? ' (no more today from this instance)' : ''}`,
					component: 'refused-post',
					site: 'LessPane',
					status: res.statusCode,
					path: path.slice(0, 200),
					text: whole.slice(0, MAX_CHARS),
					cut: whole.length > MAX_CHARS || size > MAX_CHARS * 4 || (declared ? declared > size : !req.complete),
					type: String(req.headers['content-type'] ?? '').slice(0, 100),
					origin: String(req.headers.origin ?? '').slice(0, 200),
					// Cloud Run adds the address it saw as the last one.
					ip: String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() || req.socket?.remoteAddress || '',
					...(/^[0-9a-f]{32}$/i.test(trace) && { trace })
				})
			);
		} catch (err) {
			console.error('Refused post: could not record it', err);
		}
	});
}
