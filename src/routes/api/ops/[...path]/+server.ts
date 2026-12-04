import { error } from '@sveltejs/kit';
import { business } from '#lib/config.ts';
import { handle } from '#lib/server/ops/api.ts';
import type { RequestHandler } from './$types';

// The operations assistant demo's API (/owner/assistant): see src/lib/server/ops/api.ts. Showcase mode only.
const route: RequestHandler = ({ request, params, url, getClientAddress }) => {
	if (!business.showcase.enabled) error(404, 'Not found');
	return handle(request, params.path, getClientAddress, url.origin);
};

export const GET = route;
export const POST = route;
