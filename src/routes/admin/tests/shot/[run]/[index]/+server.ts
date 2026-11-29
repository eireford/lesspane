import { error } from '@sveltejs/kit';
import { getRun, getShot } from '#lib/server/screenshots/runs.ts';
import type { RequestHandler } from './$types';

// One screenshot of a run. Owner-only like all of /admin; a run's screenshots never change, so the browser may
// keep them (privately) for a day. An AI agent may not see the owner pages as photographed in someone else's run:
// those show customers' details unmasked (its own runs photograph them masked).
export const GET: RequestHandler = async ({ params, locals }) => {
	const index = Number(params.index);
	if (locals.adminKind === 'agent') {
		const run = await getRun(params.run);
		const shot = run?.shots.find((s) => s.index === index);
		if (shot?.path.startsWith('/admin') && run?.by !== locals.admin) error(403, 'This screenshot shows customers’ details.');
	}
	const image = await getShot(params.run, index);
	if (!image) error(404, 'No such screenshot.');
	return new Response(new Uint8Array(image), {
		headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=86400, immutable', 'content-length': String(image.length) }
	});
};
