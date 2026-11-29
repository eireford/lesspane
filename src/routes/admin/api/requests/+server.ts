import { json } from '@sveltejs/kit';
import { maskForAgent } from '#lib/server/admin-access.ts';
import { expireAll } from '#lib/server/orders.ts';
import { listRequests } from '#lib/server/store.ts';
import type { RequestHandler } from './$types';

// The requests on the owner page, as JSON, with a count per status. Agents get contact details masked, as on the page.
export const GET: RequestHandler = async ({ locals }) => {
	const all = await expireAll(await listRequests());
	const requests = locals.adminKind === 'agent' ? all.map(maskForAgent) : all;
	const counts: Record<string, number> = {};
	for (const r of requests) counts[r.status] = (counts[r.status] ?? 0) + 1;
	return json({ total: requests.length, counts, masked: locals.adminKind === 'agent', requests }, { headers: { 'cache-control': 'no-store' } });
};
