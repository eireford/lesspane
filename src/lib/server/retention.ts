import { retention } from '#lib/config.ts';
import { todayIso } from '#lib/validation.ts';
import { removeEvent } from './calendar.ts';
import { deleteRequest, getRequest, listRequestsVisitedBefore, type QuoteRequest } from './store.ts';

// Keeping and deleting requests. Two ways a request leaves the database, and both remove the whole document (the
// customer's details, the job, its history) and its calendar event:
//   by age       a finished request (done or cancelled) is deleted `retention.finishedMonths` after its visit day;
//   by request   the owner deletes one finished request, when a customer asks (the privacy page tells them how).
// Each deletion writes one log line with the request's id, its status and who or what deleted it: never the
// customer's name, address, phone or email, which would defeat the deletion.

const FINISHED = new Set<QuoteRequest['status']>(['done', 'cancelled']);

/** Whether a request may be deleted at all: only once it is done or cancelled. Open work is never deleted. */
export const deletable = (r: QuoteRequest | null): r is QuoteRequest => !!r && FINISHED.has(r.status);

/** The day before which a finished request's visit is past keeping: `months` before `today`, as YYYY-MM-DD. */
export function cutoffDay(today: string, months = retention.finishedMonths): string {
	const [y, m, d] = today.split('-').map(Number);
	const first = new Date(Date.UTC(y, m - 1 - months, 1));
	// The same day of the month, or that month's last day when it is shorter (31 May back to 30 April).
	const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
	first.setUTCDate(Math.min(d, last));
	return first.toISOString().slice(0, 10);
}

function logDeletion(r: QuoteRequest, why: 'retention' | 'owner', by: string) {
	console.log(
		JSON.stringify({
			severity: 'NOTICE',
			message: `request ${r.id} deleted (${why}) by ${by}`,
			component: 'retention',
			id: r.id,
			status: r.status,
			visit_day: r.preferred_date,
			why,
			by
		})
	);
}

async function remove(r: QuoteRequest, why: 'retention' | 'owner', by: string) {
	await removeEvent(r);
	await deleteRequest(r.id);
	logDeletion(r, why, by);
}

/**
 * Deletes finished requests past the retention period, at most `retention.batch` of them. Returns how many. It
 * never throws: a failed pass is logged and tried again the next time the owner page loads.
 */
export async function purgeExpired(today = todayIso()): Promise<number> {
	try {
		const old = (await listRequestsVisitedBefore(cutoffDay(today), retention.batch)).filter(deletable);
		for (const r of old) await remove(r, 'retention', 'system');
		return old.length;
	} catch (e) {
		console.error('[retention] pass failed', e);
		return 0;
	}
}

/** The owner deletes one finished request. False if there is no such request or it is still open. */
export async function deleteByOwner(id: string, by: string): Promise<boolean> {
	const r = id ? await getRequest(id) : null;
	if (!deletable(r)) return false;
	await remove(r, 'owner', by);
	return true;
}
