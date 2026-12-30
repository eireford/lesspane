import { randomBytes } from 'node:crypto';

// One structured log line for every call to a model, from either assistant, in one shape, so "what did the AI do,
// how long did it take and what did it use" is one query in Cloud Logging (component: "model-calls").
//
// What a line holds: which assistant, the model, the trace id of the visitor's request, the round within it, how
// the call ended, the tools the model asked for (their names only), tokens and milliseconds, and a cost where the
// price list is known. What it never holds: the visitor's words, the model's words, a tool's arguments or results,
// or an IP address. The visitor's question and the answer are in chat-log.ts's line, under the same trace id.

export type ModelCall = {
	/** `back-office-screen` is the small model that reads outside text first (ops/screen.ts). */
	assistant: 'chat' | 'back-office' | 'back-office-screen';
	model: string;
	/** Ties the calls of one request together, and to the request's own log line in Cloud Logging. */
	trace: string;
	/** 1 for the first call of a request, 2 after the first round of tools, and so on. */
	round: number;
	/** answer: the model replied. tools: it asked for tools. blocked: a safety filter or refusal. error: the call failed. */
	outcome: 'answer' | 'tools' | 'blocked' | 'error';
	tools?: string[];
	ms: number;
	input_tokens?: number;
	output_tokens?: number;
	/** Tokens the model spent thinking, where the provider reports them apart. */
	thinking_tokens?: number;
	cache_read_tokens?: number;
	cache_write_tokens?: number;
	/** Dollars, only where a price list is in the code (the back-office assistant's Claude prices). */
	cost_usd?: number;
};

const TRACE = /^[0-9a-f]{32}$/;

/**
 * The trace id for a request: Google's own when Cloud Run supplies one (`X-Cloud-Trace-Context: TRACE/SPAN;o=1`),
 * so the model calls line up with the request log; otherwise a new random one. Always 32 hex characters.
 */
export function traceId(request?: Request): string {
	const given = request?.headers.get('x-cloud-trace-context')?.split('/')[0]?.toLowerCase() ?? '';
	return TRACE.test(given) ? given : randomBytes(16).toString('hex');
}

/** The log line for one model call. `project` adds the field Cloud Logging uses to group lines by trace. */
export function modelCallLine(call: ModelCall, project?: string): string {
	return JSON.stringify({
		severity: call.outcome === 'error' ? 'ERROR' : 'INFO',
		message: `model call: ${call.assistant} ${call.model} round ${call.round} ${call.outcome}${call.tools?.length ? ` (${call.tools.join(', ')})` : ''} ${call.ms}ms`,
		component: 'model-calls',
		...(project && { 'logging.googleapis.com/trace': `projects/${project}/traces/${call.trace}` }),
		...call
	});
}

export type ModelLog = (call: ModelCall) => void;
