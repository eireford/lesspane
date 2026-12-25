import { fail } from '@sveltejs/kit';
import { syncEvent } from '#lib/server/calendar.ts';
import { maskForAgent } from '#lib/server/admin-access.ts';
import { expireAll } from '#lib/server/orders.ts';
import { deleteByOwner, purgeExpired } from '#lib/server/retention.ts';
import { getRequest, listRequests, requestStatuses, setRequestStatus, updateRequest } from '#lib/server/store.ts';
import type { Actions, PageServerLoad } from './$types';

type OwnerStatus = (typeof requestStatuses)[number];

// Owner-only list of requests. Access is enforced in hooks.server.ts (HTTP Basic auth or Google sign-in).
export const load: PageServerLoad = async ({ setHeaders, locals }) => {
	setHeaders({ 'cache-control': 'no-store' });
	// Agent requests the customer never confirmed lapse here too, not only when someone opens their link.
	// Finished requests past the retention period are deleted here too (retention.ts): no scheduler to run or pay for.
	await purgeExpired();
	const requests = await expireAll(await listRequests());
	// An AI agent reads the list with customers' contact details masked, and can't change anything.
	const agent = locals.adminKind === 'agent';
	return { requests: agent ? requests.map(maskForAgent) : requests, statuses: requestStatuses, readOnly: agent };
};

export const actions: Actions = {
	status: async ({ request, url, locals }) => {
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const status = String(form.get('status') ?? '') as OwnerStatus;
		if (!id || !requestStatuses.includes(status)) return fail(400, { message: 'Invalid update.' });
		const was = await getRequest(id);
		if (!was) return fail(400, { message: 'Invalid update.' });
		// Choosing the status it already has changes nothing and leaves no line in the history.
		if (was.status !== status) await setRequestStatus(id, status, { by: 'owner', who: locals.admin ?? undefined, what: `Status changed from ${was.status} to ${status}` });
		// "Marked done by the crew" belongs to the done status only: moving a visit back clears it.
		const before = await getRequest(id);
		if (before?.done_at && status !== 'done') await updateRequest(id, { done_at: '', done_by: '' });
		// Keep the calendar in step: confirmed shows as confirmed, cancelled removes the event.
		const r = await getRequest(id);
		if (r) {
			const eventId = await syncEvent(r, url.origin);
			if (eventId !== (r.calendar_event_id || null)) await updateRequest(id, { calendar_event_id: eventId ?? "" /* Firestore rejects undefined */ });
		}
		return { updated: id };
	},
	/** The owner phoned the customer about an AI agent's request (docs/agent-ordering-plan.md, section 4). */
	checked: async ({ request, locals }) => {
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const r = id ? await getRequest(id) : null;
		if (!r || r.source !== 'agent') return fail(400, { message: 'Invalid update.' });
		const on = form.get('checked') === 'on';
		if (on !== !!r.phone_checked_at) {
			await updateRequest(
				id,
				{ phone_checked_at: on ? new Date().toISOString() : '' },
				{ by: 'owner', who: locals.admin ?? undefined, what: on ? 'Checked with the customer by phone' : 'Phone check unticked' }
			);
		}
		return { updated: id };
	},
	/** The owner deletes a finished request and the customer's details with it, for a customer who asked. */
	delete: async ({ request, locals }) => {
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		if (form.get('sure') !== 'on') return fail(400, { message: 'Tick the box to delete.' });
		if (!(await deleteByOwner(id, locals.admin ?? 'owner'))) return fail(400, { message: 'Only a finished request (done or cancelled) can be deleted.' });
		return { deleted: id };
	}
};
