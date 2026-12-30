// One log line for every question a visitor puts to an assistant on this site, with the answer it got (Eire,
// 2026-12-29: after a stranger probed wedocompute.com, the logs could not show what an assistant was asked or said).
//
// `component: "chat-log"`: the visitor's latest message and the answer, whole, how it ended, the visitor's IP address
// and the trace id that model-log.ts lines carry. The browser sends the whole conversation each turn; `turn` says how
// many messages it claimed to have, and the earlier ones have lines of their own. Google's log keeps a line 30 days
// (the project's `_Default` bucket). The chat can take a customer's contact details for a booking, so those can be in
// here too: /privacy, /trust, /evals and the notes beside the assistants say so. Change them together.
//
// Covered: the chat and the public back-office demo. Not covered: a request refused before it reaches an assistant
// (too many a minute, another site's page, too long), which is only in Cloud Run's request log.
// The hub's scripts/chat-log.py reads this and the same lines from the other two sites.

export type Exchange = {
	assistant: 'chat' | 'back-office demo';
	question: string;
	/** `answered`, `failed` or `limit`; for the demo, the run's own status. */
	outcome: string;
	answer?: string;
	ip: string;
	trace?: string;
	turn?: number;
};

export function chatLogLine(e: Exchange, project?: string): string {
	return JSON.stringify({
		severity: 'INFO',
		message: `${e.assistant} on LessPane: ${e.outcome}`,
		component: 'chat-log',
		site: 'LessPane',
		...(project && e.trace && { 'logging.googleapis.com/trace': `projects/${project}/traces/${e.trace}` }),
		...e,
		answer: e.answer ?? ''
	});
}
