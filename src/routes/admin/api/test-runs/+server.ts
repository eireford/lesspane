import { json } from '@sveltejs/kit';
import { KEEP_RUNS, effectiveStatus, getRun, listRuns } from '#lib/server/screenshots/runs.ts';
import type { RequestHandler } from './$types';

// The screenshot test's kept runs, newest first; `?run=<id>` gives one run with every page's result. Screenshots
// themselves are at /admin/tests/shot/<run>/<index>.
export const GET: RequestHandler = async ({ url }) => {
	const headers = { 'cache-control': 'no-store' };
	const wanted = url.searchParams.get('run');
	if (wanted) {
		const run = await getRun(wanted);
		return run ? json({ ...run, status: effectiveStatus(run) }, { headers }) : json({ error: 'No such run.' }, { status: 404, headers });
	}
	const runs = (await listRuns()).slice(0, KEEP_RUNS).map((r) => ({
		id: r.id,
		started_at: r.started_at,
		finished_at: r.finished_at ?? null,
		status: effectiveStatus(r),
		by: r.by,
		version: r.version,
		passed: r.shots.filter((s) => s.ok).length,
		total: r.shots.length,
		planned: r.planned,
		failures: r.shots.filter((s) => !s.ok).map((s) => ({ path: s.path, viewport: s.viewport, problems: s.problems }))
	}));
	return json({ runs }, { headers });
};
