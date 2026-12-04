import { error } from '@sveltejs/kit';
import { business, opsDemo } from '#lib/config.ts';
import type { PageServerLoad } from './$types';

// The operations assistant demo: a back office with made-up records, run by Claude, where the visitor plays the
// owner. The page talks to /api/ops (src/lib/server/ops). Only in showcase mode, like /owner.
export const load: PageServerLoad = () => {
	if (!business.showcase.enabled) error(404, 'Not found');
	return {
		caps: {
			runsPerVisitor: opsDemo.runsPerVisitor,
			recordsPerVisitor: opsDemo.recordsPerVisitor,
			sandboxHours: opsDemo.sandboxHours,
			maxSteps: opsDemo.maxSteps
		}
	};
};
