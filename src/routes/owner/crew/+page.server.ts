import { error } from '@sveltejs/kit';
import { business } from '#lib/config.ts';
import { crewVisits } from '#lib/server/admin-access.ts';
import { sampleRequests } from '#lib/server/demo.ts';
import { addDaysIso, todayIso } from '#lib/validation.ts';
import type { PageServerLoad } from './$types';

// The crew's page, for demo visitors: the same list the real /crew page shows, built by the same code from the
// made-up sample requests. Nothing is read from or written to the store. Only in showcase mode, like /owner.
export const load: PageServerLoad = () => {
	if (!business.showcase.enabled) error(404, 'Not found');
	const today = todayIso();
	return { today, visits: crewVisits(sampleRequests(), today, addDaysIso(today, 1)) };
};
