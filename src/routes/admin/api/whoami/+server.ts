import * as env from '$app/env/private';
import { json } from '@sveltejs/kit';
import { AGENT_RULES } from '#lib/server/admin-access.ts';
import { appVersion } from '#lib/version.ts';
import type { RequestHandler } from './$types';

// Who the caller is on /admin and what they may do. The first thing an agent asks, and a cheap check that its token
// works. Owner-only like all of /admin (hooks.server.ts).
export const GET: RequestHandler = ({ locals, url }) =>
	json(
		{
			email: locals.admin ?? null,
			kind: locals.adminKind ?? 'owner',
			may:
				locals.adminKind === 'agent'
					? AGENT_RULES.map((r) => `${r.label}: ${r.what}`)
					: ['Everything on the owner pages'],
			site: url.origin,
			environment: env.APP_ENV ?? 'development',
			version: appVersion
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
