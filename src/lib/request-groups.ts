import type { QuoteRequest } from '#lib/server/store.ts';

// The owner's list in the order an owner works: what needs a decision first, then the visits coming up by day,
// then what is waiting on a customer, and last what is over. Used by /admin and the demo's /owner.

export type GroupId = 'todo' | 'upcoming' | 'waiting' | 'past';
export type RequestGroup<T> = { id: GroupId; title: string; hint: string; requests: T[] };

type Sortable = Pick<QuoteRequest, 'status' | 'preferred_date' | 'preferred_window' | 'created_at'>;

/** By visit day, mornings before afternoons, then the order they came in. */
const byVisit = (a: Sortable, b: Sortable) =>
	a.preferred_date.localeCompare(b.preferred_date) ||
	Number(a.preferred_window === 'afternoon') - Number(b.preferred_window === 'afternoon') ||
	a.created_at.localeCompare(b.created_at);

export function groupRequests<T extends Sortable>(requests: T[]): RequestGroup<T>[] {
	const pick = (...statuses: QuoteRequest['status'][]) => requests.filter((r) => statuses.includes(r.status));
	const groups: RequestGroup<T>[] = [
		{ id: 'todo', title: 'To confirm', hint: 'Soonest visit first.', requests: pick('new').sort(byVisit) },
		{ id: 'upcoming', title: 'Coming up', hint: 'Confirmed visits, by day.', requests: pick('confirmed').sort(byVisit) },
		{ id: 'waiting', title: 'Waiting for the customer', hint: 'Asked for by an AI agent; nothing to do until the customer confirms.', requests: pick('awaiting_customer').sort(byVisit) },
		{ id: 'past', title: 'Finished and cancelled', hint: 'Latest visit first.', requests: pick('done', 'cancelled').sort((a, b) => byVisit(b, a)) }
	];
	return groups.filter((g) => g.requests.length);
}
