import { fail } from '@sveltejs/kit';
import { crewMayFinish, crewVisits } from '#lib/server/admin-access.ts';
import { syncEvent } from '#lib/server/calendar.ts';
import { getRequest, listRequests, setRequestStatus, updateRequest } from '#lib/server/store.ts';
import { addDaysIso, todayIso } from '#lib/validation.ts';
import type { Actions, PageServerLoad } from './$types';

// The crew's page: confirmed visits for today and tomorrow, and one thing to do, marking a visit done. Who gets in
// is decided in hooks.server.ts (CREW_EMAILS and owners). What they see is decided by crewVisits: address, the
// house, the time window, extras and notes; never the price, phone or email.
export const load: PageServerLoad = async ({ setHeaders, locals }) => {
	setHeaders({ 'cache-control': 'no-store' });
	const today = todayIso();
	return { today, visits: crewVisits(await listRequests(), today, addDaysIso(today, 1)), who: locals.admin ?? null };
};

export const actions: Actions = {
	done: async ({ request, url, locals }) => {
		const id = String((await request.formData()).get('id') ?? '');
		const r = id ? await getRequest(id) : null;
		if (!crewMayFinish(r, todayIso())) return fail(400, { message: 'That visit can’t be marked done.' });
		const by = locals.admin ?? 'owner';
		await setRequestStatus(id, 'done');
		await updateRequest(id, { done_at: new Date().toISOString(), done_by: by });
		// Keep the calendar in step, as the owner's page does.
		const now = await getRequest(id);
		if (now) {
			const eventId = await syncEvent(now, url.origin);
			if (eventId !== (now.calendar_event_id || null)) await updateRequest(id, { calendar_event_id: eventId ?? '' });
		}
		console.log(JSON.stringify({ severity: 'NOTICE', message: `crew: visit ${id} marked done by ${by}`, component: 'crew', id, by }));
		return { done: id };
	}
};
