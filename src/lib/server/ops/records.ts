// The operations demo's records: one sandbox of a made-up copy of LessPane's back office (customers, inbox, visits,
// invoices, the bank feed, expenses, the forecast), plus the assistant's approvals, outbox, activity log and runs.
// A sandbox is plain JSON, stored whole (store.ts). Prices come from computeQuote, never from the model.

import { business, opsDemo, type AddOnKey, type ServiceType, type Stories, type TimeWindow } from '#lib/config.ts';
import type { QuoteLine } from '#lib/pricing.ts';

export type Home = { windows: number; stories: Stories; service: ServiceType; addons: AddOnKey[] };

export type Customer = { id: string; name: string; email: string; phone?: string; town?: string; zip?: string; notes?: string; created: string };

export type Triage = { category: string; priority: 'high' | 'normal' | 'low'; summary: string; suspicious: boolean };

export type Message = {
	id: string;
	channel: 'email' | 'web form' | 'voicemail' | 'review';
	from_name: string;
	from_email: string;
	subject: string;
	body: string;
	received: string;
	status: 'new' | 'triaged' | 'archived';
	customer_id?: string;
	triage?: Triage;
	template?: string;
	/** Reviews only: the stars given, and whether a public reply has been approved. */
	rating?: number;
	replied?: boolean;
};

export type Lead = { id: string; customer_id: string; interest: string; status: 'new' | 'quoted' | 'booked' | 'lost'; next_step: string; updated: string };

export type Visit = {
	id: string;
	customer_id: string;
	date: string;
	window: TimeWindow;
	home: Home;
	price: number;
	status: 'booked' | 'done' | 'cancelled';
	invoice_id?: string;
	/** Paid by card on the day, so there is nothing to invoice. */
	paid_on_site?: boolean;
	notes?: string;
	/** The customer has been asked for a review of this visit (once, whoever they are). */
	review_asked?: boolean;
};

export type Invoice = {
	id: string;
	number: string;
	customer_id: string;
	visit_ids: string[];
	lines: QuoteLine[];
	total: number;
	issued: string;
	due: string;
	status: 'draft' | 'sent' | 'paid' | 'overdue';
	reminded?: boolean;
};

export type Payment = { id: string; date: string; payer: string; amount: number; method: string; memo: string; invoice_id?: string };

export type Expense = { id: string; date: string; vendor: string; amount: number; memo: string; account?: string; flagged?: boolean; note?: string };

export type Forecast = { date: string; conditions: 'clear' | 'cloudy' | 'light rain' | 'heavy rain' | 'thunderstorms' | 'high wind' | 'freezing' };

export type ApprovalKind = 'email' | 'booking' | 'reschedule' | 'send_invoice' | 'payment_reminder' | 'review_request' | 'review_reply';

export type Approval = {
	id: string;
	kind: ApprovalKind;
	title: string;
	to: string;
	subject: string;
	body: string;
	reason: string;
	status: 'pending' | 'approved' | 'rejected';
	created: string;
	decided?: string;
	customer_id?: string;
	message_id?: string;
	invoice_id?: string;
	visit_id?: string;
	date?: string;
	window?: TimeWindow;
	home?: Home;
	price?: number;
	run_id?: string;
};

export type OutboxItem = { id: string; at: string; to: string; subject: string; body: string; approval_id: string };

export type AuditEvent = { id: string; at: string; actor: 'assistant' | 'owner' | 'developer bar'; kind: string; action: string; detail: string; run_id?: string };

export type Usage = { input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens: number; model_calls: number; cost_usd: number };

/** What a run noticed about outside text: counts only, never the text. For watching whether injection attempts land. */
export type Signals = { messages_read: number; screened: number; screen_flagged: number; triaged_suspicious: number; screen_cost_usd: number };
export const emptySignals = (): Signals => ({ messages_read: 0, screened: 0, screen_flagged: 0, triaged_suspicious: 0, screen_cost_usd: 0 });

export type Run = {
	id: string;
	started: string;
	finished?: string;
	task: string;
	status: 'running' | 'done' | 'stopped' | 'declined' | 'error';
	summary: string;
	signals?: Signals;
	tool_calls: number;
	usage: Usage;
	/** The id its model calls are logged under (model-log.ts). Missing on runs made before 0.13. */
	trace?: string;
};

export type Sandbox = {
	id: string;
	today: string;
	created: string;
	counters: Record<string, number>;
	customers: Customer[];
	messages: Message[];
	leads: Lead[];
	visits: Visit[];
	invoices: Invoice[];
	payments: Payment[];
	expenses: Expense[];
	forecast: Forecast[];
	approvals: Approval[];
	outbox: OutboxItem[];
	audit: AuditEvent[];
	runs: Run[];
	usage: Usage;
};

export const emptyUsage = (): Usage => ({ input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, model_calls: 0, cost_usd: 0 });

export const nowIso = () => new Date().toISOString();

/** Today's date where the business is (America/New_York). */
export const businessToday = (now = new Date()) =>
	new Intl.DateTimeFormat('en-CA', { timeZone: business.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export const addDays = (iso: string, days: number) => {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
};

export const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

export const dayText = (iso: string) =>
	new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

export function newSandbox(id: string, today = businessToday()): Sandbox {
	return {
		id,
		today,
		created: nowIso(),
		counters: {},
		customers: [],
		messages: [],
		leads: [],
		visits: [],
		invoices: [],
		payments: [],
		expenses: [],
		forecast: [],
		approvals: [],
		outbox: [],
		audit: [],
		runs: [],
		usage: emptyUsage()
	};
}

export function nextId(sb: Sandbox, prefix: string): string {
	sb.counters[prefix] = (sb.counters[prefix] ?? 0) + 1;
	return `${prefix}${sb.counters[prefix]}`;
}

export function nextInvoiceNumber(sb: Sandbox): string {
	sb.counters.invoice_number = (sb.counters.invoice_number ?? 2040) + 1;
	return `LP-${sb.counters.invoice_number}`;
}

export function log(sb: Sandbox, actor: AuditEvent['actor'], kind: string, action: string, detail = '', runId?: string): AuditEvent {
	const event: AuditEvent = { id: nextId(sb, 'ev'), at: nowIso(), actor, kind, action, detail: detail.slice(0, 300), ...(runId && { run_id: runId }) };
	sb.audit.push(event);
	if (sb.audit.length > 400) sb.audit.splice(0, sb.audit.length - 400);
	return event;
}

export const customerById = (sb: Sandbox, id?: string) => sb.customers.find((c) => c.id === id);
export const customerName = (sb: Sandbox, id?: string) => customerById(sb, id)?.name ?? 'an unknown customer';

/** Sent invoices past their due date become overdue. */
export function refresh(sb: Sandbox): void {
	for (const inv of sb.invoices) if (inv.status === 'sent' && inv.due < sb.today) inv.status = 'overdue';
}

/** The developer bar's "Next day": yesterday's booked visits are done (ready to bill), and invoices can go overdue. */
export function advanceDay(sb: Sandbox): void {
	sb.today = addDays(sb.today, 1);
	for (const v of sb.visits) if (v.status === 'booked' && v.date < sb.today) v.status = 'done';
	refresh(sb);
}

export function recordCount(sb: Sandbox): number {
	return sb.messages.length + sb.visits.length + sb.invoices.length + sb.payments.length + sb.expenses.length + sb.forecast.length;
}

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

export function kpis(sb: Sandbox) {
	refresh(sb);
	const open = sb.invoices.filter((i) => i.status === 'sent' || i.status === 'overdue');
	const overdue = sb.invoices.filter((i) => i.status === 'overdue');
	const month = sb.today.slice(0, 7);
	const upcoming = sb.visits.filter((v) => v.status === 'booked' && v.date >= sb.today);
	const badWeather = new Set(sb.forecast.filter((f) => !['clear', 'cloudy', 'light rain'].includes(f.conditions)).map((f) => f.date));
	return {
		today: sb.today,
		new_messages: sb.messages.filter((m) => m.status === 'new').length,
		pending_approvals: sb.approvals.filter((a) => a.status === 'pending').length,
		open_leads: sb.leads.filter((l) => l.status === 'new' || l.status === 'quoted').length,
		upcoming_visits: upcoming.length,
		visits_at_risk: upcoming.filter((v) => badWeather.has(v.date)).length,
		unbilled_visits: sb.visits.filter((v) => v.status === 'done' && !v.invoice_id && !v.paid_on_site).length,
		unbilled_amount: sum(sb.visits.filter((v) => v.status === 'done' && !v.invoice_id && !v.paid_on_site).map((v) => v.price)),
		receivable: sum(open.map((i) => i.total)),
		overdue_count: overdue.length,
		overdue_amount: sum(overdue.map((i) => i.total)),
		reviews_to_answer: sb.messages.filter((m) => m.channel === 'review' && !m.replied && m.status !== 'archived').length,
		unmatched_payments: sb.payments.filter((p) => !p.invoice_id).length,
		expenses_this_month: sum(sb.expenses.filter((e) => e.date.startsWith(month)).map((e) => e.amount)),
		uncategorized_expenses: sb.expenses.filter((e) => !e.account).length
	};
}

export type Kpis = ReturnType<typeof kpis>;

/** The crew's free slots: each time window takes `visitsPerWindow` visits. */
export function freeSlots(sb: Sandbox, from: string, days: number) {
	const out: { date: string; weekday: string; window: TimeWindow; forecast: string }[] = [];
	const earliest = addDays(sb.today, business.bookingWindowDays.min);
	const start = from < earliest ? earliest : from;
	for (let i = 0; i < days; i++) {
		const date = addDays(start, i);
		if (date > addDays(sb.today, business.bookingWindowDays.max)) break;
		for (const window of ['morning', 'afternoon'] as TimeWindow[]) {
			const taken = sb.visits.filter((v) => v.status === 'booked' && v.date === date && v.window === window).length;
			const held = sb.approvals.filter((a) => a.status === 'pending' && (a.kind === 'booking' || a.kind === 'reschedule') && a.date === date && a.window === window).length;
			if (taken + held < opsDemo.visitsPerWindow) {
				out.push({ date, weekday: weekday(date), window, forecast: sb.forecast.find((f) => f.date === date)?.conditions ?? 'no forecast yet' });
			}
		}
	}
	return out;
}
