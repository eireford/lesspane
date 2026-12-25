import * as env from '$app/env/private';
import { error } from '@sveltejs/kit';
import { business } from '#lib/config.ts';
import type { PageServerLoad } from './$types';

// "How it's built": for people looking at LessPane as a piece of work. Only in showcase mode.
export const load: PageServerLoad = () => {
	if (!business.showcase.enabled) error(404, 'Not found');
	// Which sign-in this copy really uses, so the page can't claim one that isn't switched on.
	return { googleSignIn: !!env.GOOGLE_CLIENT_ID };
};
