import * as env from '$app/env/private';
import { json } from '@sveltejs/kit';
import { appVersion } from '#lib/version.ts';
import type { RequestHandler } from './$types';

// GET /health: the server is up, and which release it is. The build's deploy check reads the version here, so a
// deploy that left the old revision serving fails the build (scripts/deploy-check.mjs). It touches no storage and
// no outside service: a health check that depends on Firestore turns a Firestore blip into "the site is down".
// The address is /health, not /healthz: Google's front end keeps /healthz for itself on Cloud Run and answers 404
// before the request reaches the container, which failed the first staging build that used it (2026-12-25).
export const GET: RequestHandler = () =>
	json(
		{ ok: true, version: appVersion, env: env.APP_ENV ?? 'local' },
		{ headers: { 'cache-control': 'no-store' } }
	);
