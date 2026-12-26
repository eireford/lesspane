import * as env from '$app/env/private';
import type { Content, FunctionCall, GoogleGenAI } from '@google/genai';
import { assistant } from '#lib/config.ts';
import type { ContactDraft } from '#lib/contact-message.ts';
import { systemInstruction } from './knowledge.ts';
import { modelCallLine, traceId, type ModelLog } from '../model-log.ts';
import { runTool, toolDeclarations, type ToolContext } from './tools.ts';

// One chat turn: send the conversation to Gemini, run any tools it asks for (estimate, ZIP check, booking, a
// contact-form draft),
// and return its answer. The browser keeps the conversation and sends it whole each turn.

export type ChatMessage = { role: 'user' | 'model'; text: string };

/** Gemini could not produce an answer (failure, empty reply, or the daily limit). */
export class AssistantError extends Error {
	constructor(
		message: string,
		readonly reason: 'unavailable' | 'daily_limit' = 'unavailable'
	) {
		super(message);
	}
}

/**
 * What one model call returns; the subset of GenerateContentResponse the loop uses. `blocked` names the safety
 * filter's reason when Gemini blocked the question or its reply.
 */
export type ModelReply = {
	text?: string;
	functionCalls?: FunctionCall[];
	content?: Content;
	blocked?: string;
	/** What the call used, as Gemini reports it. */
	usage?: { input_tokens?: number; output_tokens?: number; thinking_tokens?: number };
};

/**
 * The answer when Gemini's safety filters block a question or a reply. A block is the system working, not an outage,
 * so the customer gets a short refusal rather than "the assistant isn't available".
 */
export const REFUSAL = "I can't help with that. I can answer questions about LessPane's window cleaning, give you a price, or book a visit.";

/** Finish reasons that mean a filter stopped the reply. */
const BLOCKED = new Set(['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'RECITATION', 'MODEL_ARMOR']);
export type Generate = (contents: Content[], system: string) => Promise<ModelReply>;

let client: GoogleGenAI | null = null;

/** The real model: Gemini on Vertex AI with the runtime account's credentials. */
const gemini: Generate = async (contents, system) => {
	if (!client) {
		const { GoogleGenAI } = await import('@google/genai');
		client = new GoogleGenAI({
			vertexai: true,
			project: env.GOOGLE_CLOUD_PROJECT,
			location: env.GOOGLE_CLOUD_LOCATION ?? assistant.location
		});
	}
	const response = await client.models.generateContent({
		model: env.GEMINI_MODEL ?? assistant.model,
		contents,
		config: {
			systemInstruction: system,
			tools: [{ functionDeclarations: toolDeclarations }],
			maxOutputTokens: assistant.maxOutputTokens,
			temperature: assistant.temperature
		}
	});
	const finish = response.candidates?.[0]?.finishReason;
	const blocked = response.promptFeedback?.blockReason ?? (finish && BLOCKED.has(finish) ? finish : undefined);
	const u = response.usageMetadata;
	return {
		text: response.text,
		functionCalls: response.functionCalls,
		content: response.candidates?.[0]?.content,
		blocked,
		usage: { input_tokens: u?.promptTokenCount, output_tokens: u?.candidatesTokenCount, thinking_tokens: u?.thoughtsTokenCount }
	};
};

/** Where a model call's log line goes: the server log, which Cloud Logging reads as JSON. */
const toLog: ModelLog = (call) => console.log(modelCallLine(call, env.GOOGLE_CLOUD_PROJECT));

export type AnswerOptions = {
	origin: string;
	allowModelCall: () => boolean | Promise<boolean>;
	generate?: Generate;
	now?: Date;
	/** The request's trace id (model-log.ts); a new one if the caller has none. */
	trace?: string;
	/** Receives one record per model call: tokens, time and outcome, never the words. Defaults to the server log. */
	log?: ModelLog;
};

/** One turn's reply, and the contact-form draft the assistant made in it, if it made one. */
export type Turn = { reply: string; draft?: ContactDraft };

/** The reply alone; see `turn`. */
export async function answer(messages: ChatMessage[], options: AnswerOptions): Promise<string> {
	return (await turn(messages, options)).reply;
}

export async function turn(messages: ChatMessage[], options: AnswerOptions): Promise<Turn> {
	const generate = options.generate ?? gemini;
	const trace = options.trace ?? traceId();
	const model = env.GEMINI_MODEL ?? assistant.model;
	const record = (round: number, started: number, outcome: 'answer' | 'tools' | 'blocked' | 'error', reply?: ModelReply) =>
		(options.log ?? toLog)({
			assistant: 'chat',
			model,
			trace,
			round: round + 1,
			outcome,
			...(outcome === 'tools' && { tools: (reply?.functionCalls ?? []).map((c) => c.name ?? '') }),
			ms: Date.now() - started,
			...reply?.usage
		});
	const system = systemInstruction(options.now);
	const contents: Content[] = messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
	const ctx: ToolContext = { origin: options.origin, booked: false };

	for (let round = 0; ; round++) {
		if (!(await options.allowModelCall())) throw new AssistantError('Daily limit reached', 'daily_limit');

		let reply: ModelReply;
		const started = Date.now();
		try {
			reply = await generate(contents, system);
		} catch (e) {
			console.error('Gemini request failed', e);
			record(round, started, 'error');
			throw new AssistantError('Gemini request failed');
		}

		if (reply.blocked) {
			console.warn(`Gemini blocked an answer (${reply.blocked}); sending the refusal`);
			record(round, started, 'blocked', reply);
			// A blocked reply carries no draft, even if one was made earlier in the turn.
			return { reply: REFUSAL };
		}

		const calls = reply.functionCalls ?? [];
		if (!calls.length) {
			const text = reply.text?.trim();
			record(round, started, text ? 'answer' : 'error', reply);
			if (!text) throw new AssistantError('Gemini returned no text');
			return { reply: text, ...(ctx.draft && { draft: ctx.draft }) };
		}
		record(round, started, 'tools', reply);
		if (round >= assistant.maxToolRounds) throw new AssistantError('Too many tool rounds');

		// Keep the model's own turn (it carries the call and any thought signatures), then answer every call.
		contents.push(reply.content ?? { role: 'model', parts: calls.map((functionCall) => ({ functionCall })) });
		const parts = [];
		for (const call of calls) {
			let response: Record<string, unknown>;
			try {
				response = await runTool(call.name, (call.args ?? {}) as Record<string, unknown>, ctx);
			} catch (e) {
				console.error(`Assistant tool ${call.name} failed`, e);
				response = { ok: false, error: 'That did not work on our side. Suggest trying again or using the booking page.' };
			}
			parts.push({ functionResponse: { id: call.id, name: call.name, response } });
		}
		contents.push({ role: 'user', parts });
	}
}
