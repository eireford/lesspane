import type { RequestHandler } from './$types';
import { MAX_BODY_BYTES, makeLimiter, parseCspReports } from '#lib/server/csp-report.ts';

// Browsers post Content-Security-Policy violations here (report-uri in vite.config.ts). Each one is logged as a
// "csp-reports" line for the daily digest; see #lib/server/csp-report.ts for what is kept and what is dropped.
const allow = makeLimiter();

export const POST: RequestHandler = async ({ request }) => {
	const length = Number(request.headers.get('content-length') ?? 0);
	if (length <= MAX_BODY_BYTES) {
		const body = await request.text().catch(() => '');
		for (const v of parseCspReports(body)) {
			if (!allow()) break;
			console.log(JSON.stringify({ severity: 'WARNING', component: 'csp-reports', message: `CSP blocked ${v.blocked} (${v.directive}) on ${v.page}`, ...v }));
		}
	}
	// Always 204: a browser gains nothing from an error, and nobody learns what was kept.
	return new Response(null, { status: 204 });
};
