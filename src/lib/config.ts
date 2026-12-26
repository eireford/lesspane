// All business settings in one place. Change numbers here, not in components.
//
// ESTIMATES: prices below are set from published 2026 market rates (national $4–8 per pane /
// $10–15 per window inside + out; typical job $200–320). Confirm against two or three Eastern
// Shore competitor quotes (Salisbury, Easton, Ocean City) before the pilot (see "Open questions" in the prototype spec).

export const business = {
	name: 'LessPane',
	timeZone: 'America/New_York',
	/** How far ahead customers can request a date. */
	bookingWindowDays: { min: 1, max: 60 },
	/**
	 * Showcase mode: LessPane is a working portfolio prototype, not a live service. While `enabled`,
	 * every page says so, and the confirmation page says no one will come. Set to false at launch.
	 */
	/**
	 * Public contact address in the footer. hello@lesspane.com bounces until it is added as an alternate
	 * address in Google Workspace (README, "Email"); switch back once a test message to it arrives.
	 */
	contactEmail: 'eire@wedocompute.com',
	showcase: {
		enabled: true,
		builtBy: 'Eire Ford',
		builtByUrl: 'https://eireford.com',
		sourceUrl: 'https://github.com/eireford/lesspane',
		/** The evals of the chat assistant (promptfoo), on the "How it's built" page. */
		evalsUrl: 'https://github.com/eireford/ai-evals',
		/** Eire's practice, for "want one for your business?". */
		practice: { name: 'We Do Compute', url: 'https://wedocompute.com' }
	}
};

export type ServiceType = 'exterior' | 'interior_exterior';
export type AddOnKey = 'screens' | 'tracks' | 'hard_water';
export type Stories = 1 | 2 | 3;
export type TimeWindow = 'morning' | 'afternoon';

/** An add-on is charged once per window or once per visit. */
export type AddOn = { label: string; price: number; per: 'window' | 'visit' };

export const pricing = {
	/** Base price per window, outside only, single story, USD. ESTIMATE */
	perWindow: 7,
	/**
	 * Upper floors need ladders or poles: about +$1.75 per window on 2 floors and +$3.50 on 3. Raised from
	 * 1.15 / 1.4 on 2026-11-20 at the owner's approval (published surcharges run $3–5 per window).
	 */
	storyFactor: { 1: 1.0, 2: 1.25, 3: 1.5 } as Record<Stories, number>,
	/** Inside + outside ≈ $12 per window at the base rate. ESTIMATE */
	serviceFactor: { exterior: 1.0, interior_exterior: 1.7 } as Record<ServiceType, number>,
	/** Add-on prices, USD. ESTIMATE (market: screens $1–5, tracks $2–5, hard water $10–30 per window) */
	addOns: {
		screens: { label: 'Screen cleaning', price: 3, per: 'window' },
		tracks: { label: 'Track and sill cleaning', price: 4, per: 'window' },
		hard_water: { label: 'Hard-water stain removal', price: 10, per: 'window' }
	} as Record<AddOnKey, AddOn>,
	/** Smallest job you'll take, USD. Lowered from 150 on 2026-11-20 at the owner's request (small homes run $120–200). */
	minimum: 120,
	/** Final price is rounded to the nearest multiple of this. */
	roundTo: 5,
	/** Up to 8 sides × 3 floors × a "10+" bucket (12) each = 288. */
	maxWindows: 300
};

export const serviceLabels: Record<ServiceType, string> = {
	exterior: 'Outside only',
	interior_exterior: 'Inside + outside'
};

export const timeWindowLabels: Record<TimeWindow, string> = {
	morning: 'Morning (8am–12pm)',
	afternoon: 'Afternoon (12pm–5pm)'
};

// Service area: Maryland's Eastern Shore, all nine counties (ZIPs from GeoNames, includes PO-box ZIPs).
// Trim to a launch cluster before the pilot if you can't cover the whole shore yet.
export const serviceAreaZips = new Set([
	// Caroline County: Bethlehem, Denton, Federalsburg, Goldsboro, Greensboro, Henderson, Hillsboro, Marydel, Preston, Ridgely, Templeville
	'21609', '21629', '21632', '21636', '21639', '21640', '21641', '21649', '21655', '21660',
	'21670',
	// Cecil County: Cecilton, Charlestown, Chesapeake City, Childs, Colora, Conowingo, Earleville, Elk Mills, Elkton, Georgetown, North East, Perry Point, Perryville, Port Deposit, Rising Sun, Warwick
	'21901', '21902', '21903', '21904', '21911', '21912', '21913', '21914', '21915', '21916',
	'21917', '21918', '21919', '21920', '21921', '21922', '21930',
	// Dorchester County: Cambridge, Church Creek, Crapo, Crocheron, East New Market, Fishing Creek, Hurlock, Linkwood, Madison, Rhodesdale, Secretary, Taylors Island, Toddville, Vienna, Wingate, Woolford
	'21613', '21622', '21626', '21627', '21631', '21634', '21643', '21648', '21659', '21664',
	'21669', '21672', '21675', '21677', '21835', '21869',
	// Kent County: Betterton, Chestertown, Galena, Kennedyville, Massey, Millington, Rock Hall, Still Pond, Worton
	'21610', '21620', '21635', '21645', '21650', '21651', '21661', '21667', '21678',
	// Queen Anne's County: Barclay, Centreville, Chester, Chestertown, Church Hill, Crumpton, Grasonville, Ingleside, Price, Queen Anne, Queenstown, Stevensville, Sudlersville
	'21607', '21617', '21619', '21623', '21628', '21638', '21644', '21656', '21657', '21658',
	'21666', '21668', '21690',
	// Somerset County: Crisfield, Deal Island, Ewell, Manokin, Marion Station, Princess Anne, Rehobeth, Tylerton, Upper Fairmount, Westover
	'21817', '21821', '21824', '21836', '21838', '21853', '21857', '21866', '21867', '21871',
	'21890',
	// Talbot County: Bozman, Claiborne, Cordova, Easton, Mcdaniel, Neavitt, Newcomb, Oxford, Royal Oak, Saint Michaels, Sherwood, Tilghman, Trappe, Wittman, Wye Mills
	'21601', '21612', '21624', '21625', '21647', '21652', '21653', '21654', '21662', '21663',
	'21665', '21671', '21673', '21676', '21679',
	// Wicomico County: Allen, Bivalve, Delmar, Fruitland, Hebron, Mardela Springs, Nanticoke, Parsonsburg, Pittsville, Powellville, Quantico, Salisbury, Sharptown, Tyaskin, Willards
	'21801', '21802', '21803', '21804', '21810', '21814', '21826', '21830', '21837', '21840',
	'21849', '21850', '21852', '21856', '21861', '21865', '21874', '21875',
	// Worcester County: Berlin, Bishopville, Eden, Girdletree, Newark, Ocean City, Pocomoke City, Showell, Snow Hill, Stockton, Whaleyville
	'21811', '21813', '21822', '21829', '21841', '21842', '21843', '21851', '21862', '21863',
	'21864', '21872'
]);

// ---------- Keeping and deleting requests ----------

/**
 * How long a finished request is kept. A request that is done or cancelled is deleted, with the customer's
 * details, this many months after its visit day (`src/lib/server/retention.ts`); open requests are never deleted
 * by age. Confirmed by Eire on 2026-12-24 ("deleting finished requests 24 months after the visit day is right").
 * The privacy page states the numbers from here.
 */
export const retention = {
	finishedMonths: 24,
	/**
	 * How long a deleted request can still sit in a database backup: the longest backup schedule on the production
	 * database (README, "Backups and restoring"). Change the schedule and this number together.
	 */
	backupWeeks: 14,
	/** Most requests deleted in one pass, so a first run on an old database is spread over several. */
	batch: 50
};

// ---------- Chat assistant ----------

/** The chat assistant on every page (Gemini on Vertex AI, `src/lib/server/assistant/`). */
export const assistant = {
	/** Gemini model and location; GEMINI_MODEL overrides the model. gemini-3.x is served from `global`. */
	model: 'gemini-3.5-flash-lite',
	location: 'global',
	maxOutputTokens: 800,
	temperature: 0.3,
	/** A conversation is sent whole each turn; past this many messages the visitor starts a new one. */
	maxMessages: 40,
	/** Longest message a visitor can send, in characters. */
	maxMessageChars: 1000,
	/** Tool calls (estimate, ZIP check, booking) the model may chain before it must answer. */
	maxToolRounds: 5,
	/** Usage limits, shared by every Cloud Run instance: visitor requests per minute per IP, Gemini calls per day. */
	requestsPerMinute: 10,
	dailyModelCalls: 500
};

// ---------- Contact form ----------

/**
 * The contact form at /contact: a message to the owner by email, not saved in the database. The chat assistant may
 * draft one (`draft_message`), which the person reads, changes and sends; the assistant cannot send it.
 */
export const contactForm = {
	/** Longest message, and longest name, in characters. The assistant's draft is cut to the same length. */
	maxMessageChars: 2000,
	maxNameChars: 100,
	/** Messages one visitor IP may send a minute, and all visitors together a day, across every instance. */
	perMinute: 3,
	perDay: 100
};

// ---------- Operations assistant demo ----------

/**
 * The back-office assistant demo at /owner/assistant (`src/lib/server/ops/`): Claude runs a made-up copy of the
 * business in a sandbox. Same setup and caps as wedocompute.com's (Eire's choice, 2026-12-03). The customers, money
 * and messages are made up; prices come from `pricing` and the rules from `policies`.
 */
export const opsDemo = {
	/** Claude model; CLAUDE_MODEL overrides it. */
	model: 'claude-opus-5-6',
	effort: 'medium' as 'low' | 'medium' | 'high',
	/** Most model calls, output tokens per call, and seconds in one assistant run. */
	maxSteps: 16,
	maxTokens: 8000,
	runSeconds: 150,
	/** Per visitor IP per UTC day, and for the whole site. */
	runsPerVisitor: 20,
	recordsPerVisitor: 100,
	runsPerDay: 200,
	/** Dashboard requests per visitor IP per minute (per instance). */
	requestsPerMinute: 60,
	/** A sandbox is deleted this long after its last change (Firestore TTL). */
	sandboxHours: 24,
	/** Visits the crew can do in each time window on one day. ASSUMED for the demo. */
	visitsPerWindow: 1,
	/** Days after the visit before an unpaid invoice counts as overdue. ASSUMED for the demo. */
	paymentDays: 7,
	/** Where customers leave a review. A SAMPLE link for the demo: the real one is the business's Google review link. */
	reviewUrl: 'https://reviews.example.com/lesspane',
	/** A review request goes out within this many days of the visit. ASSUMED for the demo. */
	reviewRequestDays: 7,
	/**
	 * A small model reads each inbox message first and says whether it looks like an attempt to instruct the
	 * assistant (src/lib/server/ops/screen.ts). A second layer: the assistant is told the verdict; nothing is blocked.
	 */
	screen: { enabled: true, model: 'claude-haiku-5-5', seconds: 15 }
};

// ---------- Outside AI agents ----------

/**
 * Other people's AI assistants ordering on a customer's behalf, through the MCP server (/mcp) and the HTTP API
 * (/api/v1). See docs/agent-ordering-plan.md. Every price and check is the website's own.
 */
export const agents = {
	/** Requests per minute per IP address, across the API and MCP. */
	requestsPerMinute: 20,
	/** A quote id stays valid this long. */
	quoteValidDays: 14,
	/** An agent's request waits this long for the customer to confirm it from their email, then expires. */
	confirmHours: 48,
	/** Open requests (awaiting, new or confirmed) one email address may have at once. */
	openRequestsPerEmail: 3,
	/** Longest `agent` name and `notes` an agent may send. */
	maxAgentName: 80
};

/**
 * What the assistant tells customers about how LessPane works. ASSUMED: reasonable values for a small
 * owner-operated window cleaner, to be confirmed by the owner; every one of them is listed in
 * docs/assistant-questions.md. Prices are not here: they come from `pricing` above.
 */
export const policies = {
	who: 'a small, local, owner-operated window cleaning business on Maryland\'s Eastern Shore',
	hours: 'Visits can be booked any day of the week, Sundays included. Mornings are 8am to 12pm and afternoons 12pm to 5pm; we text or email the day before with a tighter arrival time.',
	confirmation: 'A request is not final until we confirm it, usually within one business day, by text if a phone number was given, otherwise by email.',
	payment: 'No deposit and nothing up front. Pay when the job is done, by card, check, cash, Venmo or Zelle. The price quoted is the price charged unless the home turns out to be quite different from what was described (for example many more windows); then we agree any change before starting.',
	changes: 'Customers can change the day or cancel for free, any time before the visit day, with the private link in their confirmation email. No cancellation fee.',
	weather: 'Light rain does not hurt the result, so outside cleaning goes ahead in drizzle. Heavy rain, storms, high wind or freezing temperatures mean we reschedule at no charge and get in touch to pick a new day.',
	guarantee: 'Streak-free guarantee: if any window is not right, tell us within 3 days and we come back and re-clean it free.',
	/** Confirmed true by the owner on 2026-11-20. Remove if that ever stops being the case. */
	insured: 'We carry general liability insurance.',
	homeAccess: 'For outside-only cleaning nobody needs to be home, as long as gates are unlocked and pets are inside. For inside cleaning an adult needs to be home.',
	preparation: 'Before inside cleaning, clear sills and move fragile things away from windows; we move light furniture only if asked. Outside, unlock gates and keep pets indoors.',
	duration: 'A typical home takes 1 to 3 hours outside only, and roughly half as long again with inside cleaning.',
	frequency: 'Most homes need cleaning twice a year (spring and fall). Waterfront homes on the bays and the ocean, where salt spray builds up, look best with three or four visits a year.',
	notOffered: 'We do not clean gutters, solar panels, skylights reached from the roof, or buildings over three stories, and we do not do pressure washing or commercial storefronts. For those, say plainly that we cannot help with them.',
	referral: 'The credit goes to the existing customer who refers a friend: $20 off their next visit. The new customer who was referred gets no discount. We apply it by hand: the new customer mentions who referred them when booking (in the notes) or by email. It is not part of the online price.',
	screenRepair: 'We repair bent frames and small tears, and can re-screen a window. Screen repair is priced separately after we have seen the screen, so there is no online price: the customer emails us.'
};

// ---------- Testimonials ----------

/** A quote shown on the home page. `sample` ones were written for the demo and are never presented as real. */
export type Testimonial = { quote: string; who: string; sample: boolean };

/**
 * SAMPLES until real reviews exist. They are labelled "Sample" on the page and only shown while showcase mode is
 * on, so turning the demo off hides them. A real one needs `sample: false`, the customer's words exactly and their
 * permission. The chat assistant never quotes testimonials.
 */
export const testimonials: Testimonial[] = [
	{
		quote: 'Got a price on my phone in a minute, and it was the same price on the day. The bay windows haven\'t looked this clear since we moved in.',
		who: 'Homeowner, Easton',
		sample: true
	},
	{
		quote: 'Salt spray had left a haze on every window facing the bay. They cleared it, and fixed two torn screens while they were here.',
		who: 'Waterfront home, Cambridge',
		sample: true
	},
	{
		quote: 'After pollen season the whole house looked yellow. Inside and out in one afternoon, shoe covers on, nothing out of place.',
		who: 'Two-story home, Salisbury',
		sample: true
	}
];

/** The testimonials to show: sample ones only while showcase mode is on, real ones always. */
export const visibleTestimonials = (showcase = business.showcase.enabled): Testimonial[] =>
	testimonials.filter((t) => !t.sample || showcase);
