import { error } from '@sveltejs/kit';
import { agents, assistant, business, opsDemo } from '#lib/config.ts';
import chat from '../../../evals/results/chat.json';
import draft from '../../../evals/results/draft.json';
import ops from '../../../evals/results/ops.json';
import type { PageServerLoad } from './$types';

// "How the AI is tested and watched": the recorded results of the evals, and what is logged for every model call.
// The numbers are read from files a run wrote (evals/results/), never typed into the page. Only in showcase mode.
export const load: PageServerLoad = () => {
	if (!business.showcase.enabled) error(404, 'Not found');
	return {
		ops,
		chat,
		draft,
		limits: {
			chatPerMinute: assistant.requestsPerMinute,
			chatPerDay: assistant.dailyModelCalls,
			agentsPerMinute: agents.requestsPerMinute,
			opsRunsPerVisitor: opsDemo.runsPerVisitor,
			opsRunsPerDay: opsDemo.runsPerDay,
			opsMaxSteps: opsDemo.maxSteps,
			opsRunSeconds: opsDemo.runSeconds
		},
		chatModel: assistant.model
	};
};
