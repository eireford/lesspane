import * as env from '$app/env/private';
import { error } from '@sveltejs/kit';
import { agents, assistant, business, opsDemo } from '#lib/config.ts';
import type { PageServerLoad } from './$types';

// "Trust": the answers a buyer's security questionnaire asks for, in one plain page. Only in showcase mode.
// What can differ between copies of the site is read from the running server, so the page can't claim a sign-in
// this copy doesn't have.
export const load: PageServerLoad = () => {
	if (!business.showcase.enabled) error(404, 'Not found');
	return {
		googleSignIn: !!env.GOOGLE_CLIENT_ID,
		crewListed: !!env.CREW_EMAILS,
		agentAccess: !!(env.ADMIN_AGENTS && env.ADMIN_AGENT_AUDIENCE),
		chatModel: env.GEMINI_MODEL ?? assistant.model,
		opsModel: env.CLAUDE_MODEL || opsDemo.model,
		confirmHours: agents.confirmHours,
		sandboxHours: opsDemo.sandboxHours
	};
};
