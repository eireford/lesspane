import { describe, expect, it } from 'vitest';
import { contactForm } from '#lib/config.ts';
import { cleanDraft, cleanLine, cleanText, parseContactMessage } from './contact-message.ts';
import { ownerContactMessage } from './server/messages.ts';
import { rawEmail } from './server/mime.ts';

// The contact form's message and the chat assistant's draft of one. The draft is written by a model from whatever
// a visitor typed, so these check that it stays plain words in a box: no hidden text, no runaway length, no way to
// add a header to the owner's email.

const form = (fields: Record<string, string>) => new URLSearchParams(fields);
/** The email as it goes on the wire: headers decoded, body left encoded. */
const headersOf = (e: Parameters<typeof rawEmail>[0]) => Buffer.from(rawEmail(e), 'base64url').toString('utf8').split('\r\n\r\n')[0].split('\r\n');

describe('cleaning text', () => {
	it('keeps ordinary writing as it was, in any language', () => {
		const text = 'Hello,\n\nMy back windows are 3 m up: can you reach them?\nGracias, José 🙂';
		expect(cleanText(text)).toBe(text);
	});

	it('removes characters that hide or reorder text', () => {
		const sneaky = 'Call me\u200b back\u202e dlo si siht\u202c now\u0000\u0007\ufeff';
		expect(cleanText(sneaky)).toBe('Call me back dlo si siht now');
		expect(cleanLine('Pat\u200d Doe\u2028', 100)).toBe('Pat Doe');
	});

	it('makes line ends one kind and allows one blank line at most', () => {
		expect(cleanText('one\r\ntwo\rthree\n\n\n\n\nfour  \n')).toBe('one\ntwo\nthree\n\nfour');
	});

	it('cuts to the limit', () => {
		expect(cleanText('x'.repeat(5000))).toHaveLength(contactForm.maxMessageChars);
		expect(cleanLine('n'.repeat(500), contactForm.maxNameChars)).toHaveLength(contactForm.maxNameChars);
	});

	it('makes a name one line', () => {
		expect(cleanLine('Pat\r\nBcc: everyone@example.com', 100)).toBe('Pat Bcc: everyone@example.com');
	});
});

describe('a draft from the assistant', () => {
	it('is nothing without a message', () => {
		for (const raw of [null, undefined, 'text', 7, {}, { message: '   ' }, { message: '\u200b\u200b' }, { name: 'Pat' }]) {
			expect(cleanDraft(raw)).toBeNull();
		}
	});

	it('keeps only the three fields, cleaned', () => {
		const draft = cleanDraft({ message: ' Hi\u200b there ', name: ' Pat\nDoe ', email: 'PAT@Example.com', to: 'someone@else.example', subject: 'x', html: '<b>' });
		expect(draft).toEqual({ message: 'Hi there', name: 'Pat Doe', email: 'pat@example.com' });
	});

	it('drops an email that is not one, and one carrying extra lines', () => {
		expect(cleanDraft({ message: 'Hi', email: 'not an email' })).toEqual({ message: 'Hi' });
		expect(cleanDraft({ message: 'Hi', email: 'pat@example.com\nBcc: x@example.com' })).toEqual({ message: 'Hi' });
	});

	it('survives a trip through the browser storage', () => {
		const draft = cleanDraft({ message: 'Line one\n\nLine two', name: 'Pat', email: 'pat@example.com' });
		expect(cleanDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
	});

	it('leaves markup as plain characters (the pages print it as text, never as HTML)', () => {
		const draft = cleanDraft({ message: '<script>alert(1)</script> <img src=x onerror=alert(1)>' });
		expect(draft?.message).toBe('<script>alert(1)</script> <img src=x onerror=alert(1)>');
	});
});

describe('the form as the server accepts it', () => {
	it('takes a message with an email, and lowercases the address', () => {
		expect(parseContactMessage(form({ email: ' Pat@Example.com ', name: 'Pat', message: 'Hello' }))).toEqual({
			ok: true,
			value: { email: 'pat@example.com', name: 'Pat', message: 'Hello' }
		});
	});

	it('needs an email and a message', () => {
		const out = parseContactMessage(form({ email: 'nope', message: ' ' }));
		expect(out.ok).toBe(false);
		expect(!out.ok && Object.keys(out.errors)).toEqual(['email', 'message']);
	});

	it('refuses a message over the limit and does not cut it quietly', () => {
		const out = parseContactMessage(form({ email: 'pat@example.com', message: 'x'.repeat(contactForm.maxMessageChars + 1) }));
		expect(out.ok).toBe(false);
		expect(!out.ok && out.errors.message).toContain(String(contactForm.maxMessageChars));
	});

	it('refuses an address with a line break or a second address in it', () => {
		for (const email of ['pat@example.com\r\nBcc: x@example.com', 'pat@example.com, x@example.com', 'pat@example.com x@example.com']) {
			expect(parseContactMessage(form({ email, message: 'Hi' })).ok).toBe(false);
		}
	});
});

describe("the owner's email", () => {
	const send = (fields: Record<string, string>) => {
		const parsed = parseContactMessage(form(fields));
		if (!parsed.ok) throw new Error('expected a valid message');
		return ownerContactMessage(parsed.value, 'owner@example.com', 'https://lesspane.test');
	};

	it('goes to the owner, answers to the writer, and carries the message', () => {
		const email = send({ email: 'pat@example.com', name: 'Pat Doe', message: 'Do you clean skylights?' });
		expect(email).toMatchObject({ to: 'owner@example.com', replyTo: 'pat@example.com', subject: 'Message from Pat Doe' });
		expect(email.text).toContain('Do you clean skylights?');
		expect(email.text).toContain('https://lesspane.test/contact');
	});

	it('cannot be given extra headers through the name or the message', () => {
		const email = send({
			email: 'pat@example.com',
			name: 'Pat\r\nBcc: victim@example.com\r\nSubject: hijacked',
			message: 'Hi\r\n\r\nBcc: victim@example.com\r\nContent-Type: text/html\r\n\r\n<h1>x</h1>'
		});
		const headers = headersOf({ from: 'LessPane <hello@lesspane.com>', ...email });
		expect(headers.map((h) => h.split(':')[0])).toEqual(['From', 'To', 'Reply-To', 'Subject', 'MIME-Version', 'Content-Type', 'Content-Transfer-Encoding']);
		expect(headers.filter((h) => /^bcc:/i.test(h))).toEqual([]);
		expect(headers.find((h) => h.startsWith('Content-Type'))).toBe('Content-Type: text/plain; charset=UTF-8');
	});
});
