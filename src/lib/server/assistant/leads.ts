// Chat questions that look like interest in the person who built LessPane (hiring, an app like this one), for the
// daily digest in the hub (docs/notifications.md; the job is wedocompute-com backend/jobs/digest.py). Booking and
// price questions are this demo's normal business, so they don't count. A keyword check, not a model; this line holds
// the question alone, cut short; the whole exchange is in chat-log.ts's.

const TERMS =
	/\b(hire|hiring|developer|engineer|freelanc\w*|contract(?:or|ing)?|consult\w*|who (?:built|made|designed) (?:this|it|the (?:site|app))|built this|build (?:me|us|one|my|our|an? (?:app|site|website))|(?:app|site|website) like this|for my (?:business|company|shop)|white[- ]?label|license|software|agency|eire|we do compute)\b/gi;

export const EXCERPT_CHARS = 240;

export function leadTerms(text: string): string[] {
	const seen: string[] = [];
	for (const m of text.matchAll(TERMS)) {
		const term = m[1].toLowerCase();
		if (!seen.includes(term)) seen.push(term);
	}
	return seen;
}

export function excerpt(text: string): string {
	const line = text.split(/\s+/).filter(Boolean).join(' ');
	return line.length <= EXCERPT_CHARS ? line : line.slice(0, EXCERPT_CHARS - 1) + '…';
}

/** One `chat-leads` JSON line if the question looks like a lead for the builder. Returns whether it wrote one. */
export function logChatLead(question: string, log: (line: string) => void = console.log): boolean {
	const terms = leadTerms(question);
	if (terms.length === 0) return false;
	log(
		JSON.stringify({
			severity: 'NOTICE',
			message: `chat lead on LessPane: ${terms.join(', ')}`,
			component: 'chat-leads',
			site: 'LessPane',
			terms,
			excerpt: excerpt(question)
		})
	);
	return true;
}
