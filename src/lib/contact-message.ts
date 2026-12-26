import { contactForm } from '#lib/config.ts';

// A message to the owner through the contact form (/contact), and the draft of one that the chat assistant may
// write. One set of rules for both: the assistant's draft is cleaned here before the browser gets it, the form
// cleans it again when it is sent, and only the person can send it.

/** Where the chat leaves a draft for the contact form: the browser's sessionStorage, never the address bar. */
export const DRAFT_KEY = 'lesspane-contact-draft';

/** Fired on `window` when a new draft is put there while the contact form is already open. */
export const DRAFT_EVENT = 'lesspane:contact-draft';

export type ContactDraft = { message: string; name?: string; email?: string };
export type ContactMessage = { name: string; email: string; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * Characters that can hide or reorder text: controls (but not the line feed), and "format" characters such as
 * zero-width spaces, direction overrides and the byte-order mark, plus the two Unicode line separators.
 */
const HIDDEN = /(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** One line of plain text: no line breaks, no hidden characters, cut to `max`. */
export function cleanLine(raw: unknown, max: number): string {
	return String(raw ?? '')
		.normalize('NFC')
		.replace(/[\r\n\t]+/g, ' ')
		.replace(HIDDEN, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);
}

/** Plain text of a few paragraphs: hidden characters out, line ends made one kind, at most one blank line in a row, cut to `max`. */
export function cleanText(raw: unknown, max: number = contactForm.maxMessageChars): string {
	return String(raw ?? '')
		.normalize('NFC')
		.replace(/\r\n?/g, '\n')
		.replace(/\t/g, ' ')
		.replace(HIDDEN, '')
		.replace(/[ ]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim()
		.slice(0, max)
		.trim();
}

/**
 * A draft from the chat assistant (or read back from the browser's storage), made safe to show and to put in the
 * form. Returns null when there is no message. An email that doesn't look like one is dropped, not kept.
 */
export function cleanDraft(raw: unknown): ContactDraft | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	const message = cleanText(r.message);
	if (!message) return null;
	const name = cleanLine(r.name, contactForm.maxNameChars);
	const email = cleanLine(r.email, 200).toLowerCase();
	return { message, ...(name && { name }), ...(EMAIL.test(email) && { email }) };
}

export type ContactErrors = Partial<Record<'email' | 'message', string>>;

/** The contact form as the server accepts it. The email is required, so the owner can answer. */
export function parseContactMessage(src: FormData | URLSearchParams): { ok: true; value: ContactMessage } | { ok: false; errors: ContactErrors; values: ContactMessage } {
	const str = (k: string) => {
		const v = src.get(k);
		return typeof v === 'string' ? v : '';
	};
	const rawMessage = str('message');
	const value: ContactMessage = {
		name: cleanLine(str('name'), contactForm.maxNameChars),
		email: str('email').trim().toLowerCase(),
		message: cleanText(rawMessage)
	};
	const errors: ContactErrors = {};
	if (!EMAIL.test(value.email) || value.email.length > 200) errors.email = 'Enter a valid email address, so we can answer.';
	if (!value.message) errors.message = 'Write your message.';
	else if (rawMessage.trim().length > contactForm.maxMessageChars) errors.message = `Please keep it under ${contactForm.maxMessageChars} characters.`;
	return Object.keys(errors).length ? { ok: false, errors, values: { ...value, message: rawMessage.slice(0, contactForm.maxMessageChars * 2) } } : { ok: true, value };
}
