import type { AddOnKey, ServiceType, TimeWindow } from '#lib/config.ts';
import { PACKAGES, totalWindows, type Layout } from '#lib/layout.ts';
import { computeQuote } from '#lib/pricing.ts';
import { addDaysIso, todayIso } from '#lib/validation.ts';
import type { HistoryEntry, QuoteRequest, RequestStatus } from './store';

// Made-up requests for the demo's owner view (/owner), so visitors can see the owner's side without the
// real /admin page, which holds real people's details. Names are invented, emails use example.com and phones
// the 555-01xx range kept for fiction. Every price comes from computeQuote, like a real booking's.

type Sample = {
	name: string;
	address: string;
	zip: string;
	layout: Layout;
	service: ServiceType;
	addOns: AddOnKey[];
	/** Visit day, in days from today. */
	day: number;
	window: TimeWindow;
	status: RequestStatus;
	/** When the request came in, in hours before now. */
	hoursAgo: number;
	notes?: string;
	noPhone?: boolean;
	/** Made by an outside AI agent: its name for itself, and whether the owner has phoned to check. */
	agent?: string;
	phoneChecked?: boolean;
};

const [cottage, family, large] = PACKAGES.map((p) => p.layout);
const lShape: Layout = { floors: 2, sides: 6, windows: [[3, 3], [2, 2], [1, 1], [1, 1], [1, 0], [2, 1]] };

const SAMPLES: Sample[] = [
	{ name: 'Avery Brooks', address: '12 Goldsborough St', zip: '21601', layout: family, service: 'interior_exterior', addOns: ['screens'], day: 3, window: 'morning', status: 'new', hoursAgo: 1, notes: 'Gate code 1234. Friendly dog.' },
	{ name: '', address: '', zip: '21801', layout: cottage, service: 'exterior', addOns: [], day: 4, window: 'afternoon', status: 'new', hoursAgo: 5, noPhone: true },
	{ name: 'Drew Collins', address: '4 Harbor Rd', zip: '21662', layout: family, service: 'exterior', addOns: [], day: 6, window: 'afternoon', status: 'awaiting_customer', hoursAgo: 0.5, agent: 'ChatGPT, OpenAI' },
	{ name: 'Jordan Price', address: '9 Bayshore Dr', zip: '21842', layout: large, service: 'exterior', addOns: ['hard_water'], day: 2, window: 'morning', status: 'confirmed', hoursAgo: 26, notes: 'Salt haze on the bay side.', agent: 'Claude, Anthropic', phoneChecked: true },
	{ name: 'Riley Chen', address: '210 High St', zip: '21620', layout: lShape, service: 'exterior', addOns: ['tracks'], day: 5, window: 'afternoon', status: 'confirmed', hoursAgo: 30 },
	{ name: 'Morgan Tilghman', address: '33 Talbot St', zip: '21663', layout: family, service: 'exterior', addOns: [], day: 1, window: 'afternoon', status: 'confirmed', hoursAgo: 52 },
	{ name: 'Casey Ennis', address: '7 Mill St', zip: '21613', layout: cottage, service: 'interior_exterior', addOns: ['screens', 'tracks'], day: 6, window: 'morning', status: 'new', hoursAgo: 60 },
	{ name: 'Taylor Dukes', address: '118 Main St', zip: '21811', layout: family, service: 'exterior', addOns: ['screens'], day: -2, window: 'morning', status: 'done', hoursAgo: 140 },
	{ name: 'Sam Whitby', address: '61 Dover St', zip: '21601', layout: cottage, service: 'exterior', addOns: ['screens'], day: 0, window: 'morning', status: 'confirmed', hoursAgo: 75, notes: 'Park on the street. Side gate is unlocked.' },
	{ name: 'Quinn Harper', address: '52 Bow St', zip: '21921', layout: large, service: 'exterior', addOns: [], day: 3, window: 'afternoon', status: 'cancelled', hoursAgo: 170 }
];

/** A made-up history that fits a sample's status: how it arrived, then what happened to it. */
function sampleHistory(s: Sample, now: Date): HistoryEntry[] {
	const at = (hoursAfter: number) => new Date(now.getTime() - Math.max(s.hoursAgo - hoursAfter, 0.05) * 3600_000).toISOString();
	const lines: HistoryEntry[] = [
		s.agent
			? { at: at(0), by: 'agent', who: s.agent, what: 'Requested for the customer; waiting for the customer to confirm' }
			: { at: at(0), by: 'customer', what: 'Requested on the website' }
	];
	if (s.agent && s.status !== 'awaiting_customer') lines.push({ at: at(0.4), by: 'customer', what: "Confirmed the assistant's request from their email" });
	if (s.phoneChecked) lines.push({ at: at(2), by: 'owner', who: 'owner@example.com', what: 'Checked with the customer by phone' });
	if (s.status === 'confirmed' || s.status === 'done') lines.push({ at: at(3), by: 'owner', who: 'owner@example.com', what: 'Status changed from new to confirmed' });
	if (s.status === 'done') lines.push({ at: at(s.hoursAgo - 44), by: 'crew', who: 'crew@example.com', what: 'Marked done on the crew page' });
	if (s.status === 'cancelled') lines.push({ at: at(20), by: 'customer', what: 'Cancelled from their private link' });
	return lines;
}

/** The sample requests, newest first, with visit days counted from `now` in the business's time zone. */
export function sampleRequests(now = new Date()): QuoteRequest[] {
	const today = todayIso(undefined, now);
	return SAMPLES.map((s, i) => {
		const windows = totalWindows(s.layout);
		const first = s.name.split(' ')[0].toLowerCase();
		return {
			id: `sample-${i + 1}`,
			created_at: new Date(now.getTime() - s.hoursAgo * 3600_000).toISOString(),
			address: s.address,
			zip: s.zip,
			stories: s.layout.floors,
			window_count: windows,
			service_type: s.service,
			add_ons: s.addOns,
			quoted_price: computeQuote({ windows, stories: s.layout.floors, service: s.service, addons: s.addOns }).total,
			preferred_date: addDaysIso(today, s.day),
			preferred_window: s.window,
			name: s.name,
			phone: s.noPhone ? '' : `(410) 555-01${String(10 + i * 7).padStart(2, '0')}`,
			email: `${first || 'homeowner'}@example.com`,
			notes: s.notes ?? '',
			status: s.status,
			source: s.agent ? ('agent' as const) : ('web' as const),
			...(s.agent && { agent_name: s.agent }),
			history: sampleHistory(s, now),
			...(s.phoneChecked && { phone_checked_at: new Date(now.getTime() - (s.hoursAgo - 2) * 3600_000).toISOString() })
		};
	}).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
