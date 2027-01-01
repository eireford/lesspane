# LessPane prototype

Instant window washing quotes and booking requests for lesspane.com.
SvelteKit 3 (TypeScript, Svelte 5) running on Cloud Run, with Firestore for storage.

**Live demo:** [lesspane.com](https://lesspane.com) · Built by [Eire Ford](https://eireford.com) to a local window
cleaner's spec, and now kept as a working showcase. Bookings made on the demo are not real jobs.

Highlights:

- A gesture-driven quote flow where every swipe has a tap and keyboard equivalent.
- Prices are recomputed on the server, so the browser never sends a price.
- Customers manage a booking through a private emailed link. No accounts, and only a hash of the token is stored.
- Optional Google Workspace integration (Gmail send, Calendar, admin sign-in) through keyless domain-wide delegation.
- Push to `main` deploys staging; a `v*` tag deploys production on Cloud Run.

The landing page (`/`) explains how it works and offers **two ways in**: pick a **ready-made package**
(Cottage, Family home, Large home: each a sketch, a typical window count and its price; it opens the estimate
summary), or **answer a few quick questions** on `/quote`.

The quick questions are a **short process**. Each step shows a sketch with a sensible default already chosen: accept it
with **✓ Looks right**, or change it by swiping the card or tapping ‹ ›. The estimate stays pinned at the top.

| Step | Options | Starts at |
| --- | --- | --- |
| How many floors? | 1, 2, 3 | 2 |
| Which sides get cleaned? | 1 to 8 sides (past four: a cut corner, an L, an angled L, a T) | four |
| Each side × each floor | None, 1–2, 3–4, 5–6, 7–9, 10+ windows | front and back 3–4, the ends 1–2 |
| Your estimate | summary with "change" links, plus extras: inside, screens, tracks, hard water | no extras |

"Use suggested counts for the rest" jumps from any window step to the summary. Each window range is priced
at its top end (`count` in `src/lib/layout.ts`), so the estimate doesn't come in low.

**Book a time** opens `/book`: the job and its price, a sun dial (tap a day, drag the sun for morning or
afternoon; starts a few days out, not Sunday, morning), and an email (the only required field; name, phone and address are optional, and a ZIP that is given must be
one we serve). ← goes back to the
summary with every choice kept. The saved request includes the window range for every side and floor. A
confirmation page follows,
plus a password-protected owner page at `/admin`.

## Run it locally

Requires Node 22.

```bash
npm install
cp .env.example .env      # then set ADMIN_PASSWORD
npm run dev               # http://localhost:5173
```

Locally, requests are saved to `.data/requests.json` and emails are printed to the terminal,
so you need no Google Cloud or email account to try the whole flow.

**[docs/development.md](docs/development.md)** covers the fast loop: opening it from Windows, phone testing, the headless
smoke test (`npm run smoke`), sample data for `/admin`, running the production container, and one-command
staging deploys.

### Manage your booking (no accounts)

Customers never create an account. Each request gets a private link, `/manage/<token>`, shown on the thanks page
and included in the confirmation email. It shows the booking and, until the visit day, lets the customer pick a
new day and time (the request goes back to "new" for you to reconfirm) or cancel. You and the customer are
emailed about every change.

The token is 24 random bytes. Only its SHA-256 hash is stored (`manage_hash`), so the database alone can't open a
booking; a wrong link returns 404. The page sends `noindex` and `no-store`. Older requests made before this
feature have no link.

## Where things live

| Path | What it is |
| --- | --- |
| `src/lib/config.ts` | **All business settings**: per-window rate, factors, add-ons, minimum, service-area ZIPs. Prices are market estimates; ZIPs are placeholders. |
| `src/lib/pricing.ts` | Quote formula: `max(minimum, round(windows × rate × story × service + add-ons))`; add-ons are per window or per visit |
| `src/lib/validation.ts` | Input checks shared by all screens |
| `src/lib/server/store.ts` | `quote_requests` storage: Firestore or local JSON file |
| `src/lib/server/email.ts`, `messages.ts` | Sending email (Gmail, Resend or the log); the words of every email |
| `src/lib/calendar-event.ts`, `src/lib/server/calendar.ts` | A booking as a Google Calendar event; keeping it in sync |
| `src/routes/owner/`, `src/routes/built/`, `src/lib/server/demo.ts` | Showcase only: the owner's side with sample requests, and "How it's built" |
| `src/hooks.server.ts` | Basic auth for `/admin`, security headers |
| `src/routes/` | The quote screen (`+page.svelte`), confirmation (`quote/thanks`) and `/admin` |
| `src/routes/+page.svelte`, `src/routes/quote/` | Landing page with packages; the quick-questions steps and summary |
| `src/routes/manage/[token]/` | The customer's private manage page: view, reschedule, cancel |
| `src/routes/book/` | Booking page: day and time, contact details, and the server action that saves the request |
| `src/lib/components/` | `RequestCard` (a request as the owner sees it), `LayoutSketch` (the drawing for each step), `SketchWindow`, `SwipeCard`, `SunDial` (booking page); `GrimeDefs` (shared dirt effects), `Icon` |
| `src/lib/layout.ts` | The layout model: floors, sides, window buckets, defaults, and query-string encoding |
| `static/manifest.webmanifest`, `static/icons/` | PWA manifest and icons (installable to home screen) |
| `Dockerfile`, `cloudbuild.yaml` | Container and Cloud Run deploy |
| `firestore.rules` | Denies all direct client access to Firestore |
| `src/lib/server/ops/`, `src/routes/owner/assistant/` | Showcase only: the back-office assistant demo (Claude, sandboxes, approval queue); `docs/operations-demo.md` |
| `src/lib/server/assistant/` | The chat assistant: Gemini on Vertex AI (`chat.ts`), its knowledge (`knowledge.ts`), its tools (`tools.ts`: estimate, ZIP check, booking) and usage limits (`limits.ts`) |
| `src/routes/api/chat/+server.ts`, `src/lib/components/ChatPanel.svelte` | The chat endpoint and the "Ask us" panel on every page |
| `src/lib/server/orders.ts`, `agent-api.ts`, `src/routes/mcp/`, `src/routes/api/v1/`, `src/routes/confirm/` | Ordering by outside AI agents: the rules, the tool definitions, the MCP server, the HTTP API, the customer's confirm page |
| `src/routes/agents/demo/`, `src/lib/agent-demo.ts`, `agent-client.ts`, `src/lib/components/agents/` | The live AI agents demo: discovery, each AI maker's setup, conversations and a tool console |
| `src/routes/admin/tests/`, `src/lib/server/screenshots/` | The screenshot test: headless Chromium (`browser.ts`), the pages and checks (`runner.ts`), the last ten runs (`runs.ts`) |

Prices are always recomputed on the server; the browser never sends a price.

## Chat assistant

An **Ask us** button on every page (and a card on the landing page) opens a chat with an AI assistant. It explains
the services and how LessPane works, answers window-cleaning questions, estimates a job and books a visit.

- **Model:** Gemini (`gemini-3.5-flash-lite`) on Vertex AI, called with the Cloud Run account `lesspane-run`
  (Vertex AI User).
- **Prices and bookings:** the assistant uses tools that run the site's own code. `estimate_price` uses
  `computeQuote`, `check_zip` uses the service-area list, and `book_appointment` uses the same validation, storage,
  emails and calendar sync as `/book`. The model never sets a price.
- **Messages to the owner:** the chat can draft one (`draft_message`) when a customer wants a person or asks for
  something it can't do. The draft shows under the reply with a button that opens it in the contact form
  (`/contact`), passed through the tab's `sessionStorage`, never the address bar. The chat has no tool that sends:
  the customer reads the draft, changes it and presses Send, or doesn't. The draft is cleaned on the server and
  again in the browser (`src/lib/contact-message.ts`: hidden characters out, 2,000 characters at most).
- **Confirmation before booking:** it shows a summary, asks the customer to confirm, books at most once per reply,
  and returns the customer's private manage link.
- **What it knows:** prices and packages come from `config.ts`. How LessPane works is in `policies` in the same
  file. Window-cleaning know-how is in `knowledge.ts`. The owner confirmed them on 2026-11-20; the decisions and what is still open are in
  **[docs/assistant-questions.md](docs/assistant-questions.md)**, and the steps before going live in
  **[docs/launch-checklist.md](docs/launch-checklist.md)**.
- **Usage limits:** 1,000 characters per message, 40 messages per conversation, 10 requests per visitor IP per
  minute (429), and 500 Gemini calls a day (503). Both are counted in Firestore (`ops_usage`), so every instance
  shares them; if Firestore fails, each instance falls back to its own count.
- **Locally:** chat needs Google credentials (`gcloud auth application-default login`) and
  `GOOGLE_CLOUD_PROJECT=lesspane`. Without them the panel shows "isn't available" and the rest of the site works.
- **Testing:** `npm run smoke -- --chat` asks it a question in the browser and has it draft a message that opens
  in the contact form (real Gemini calls). `npm run evals:draft` runs the drafting cases three times each on the
  real model, graded by code, and rewrites `evals/results/draft.json`, which `/evals` shows; commit it after a run.
- **Other AI agents ordering on their own:** see the next section.

### Contact form (`/contact`)

A message to the owner: email (required, so the owner can answer), name (optional) and up to 2,000 characters. It
is emailed to `OWNER_EMAIL` (the site's contact address if that isn't set) with the writer as the reply address,
and is not saved in the database. The page says "Sent" only when the email went; if it fails, the page says so and
gives the email address. Limits: 3 a minute per visitor IP and 100 a day for the site (`contactForm` in
`config.ts`), counted across instances, with the usual limit alert. A hidden field catches bots. The log gets one
`contact-form` line per message with the outcome, never the writer or the words.

The home page also shows three **sample testimonials** (`testimonials` in `config.ts`), each tagged "Sample". They
show only in showcase mode, and the assistant never quotes them.

## Ordering by outside AI agents

Someone's own AI assistant (ChatGPT, Claude, Gemini or a developer's agent) can price and request a visit for
them, through the same code as the website. The plan, its phases and the decisions behind it are in
**[docs/agent-ordering-plan.md](docs/agent-ordering-plan.md)**; phases 0–2 are built.

| Door | Where | What |
| --- | --- | --- |
| MCP server | `/mcp` | Streamable HTTP, stateless, no sign-in: one JSON-RPC message per POST, one JSON answer (`src/routes/mcp/+server.ts`) |
| HTTP API | `/api/v1/...`, described at `/openapi.json` | The same eight operations as JSON |
| For agents to read | `/agents`, `/llms.txt` | How to order, the rules, the packages (`src/lib/agent-guide.ts`) |
| For search engines | JSON-LD on the home page | `HomeAndConstructionBusiness` with the counties, hours and package prices |

**Signing in is optional (OAuth).** An agent's app can prove which email address it acts for: its person types
their email, opens the link LessPane sends (in the same browser) and presses Allow, for one hour. No accounts, no
passwords. A signed-in agent may book only for that address and can call `list_my_bookings`; a new visit still
waits for the customer's emailed confirmation. Design and choices: `docs/agent-identity.md`. Try it locally with
`npm run smoke:oauth` (see the top of `scripts/oauth-smoke.mjs`).

`server.js` is the production entry. It starts the SvelteKit build and lets the agents' doors (the API, MCP and the OAuth token and registration endpoints) take a POST that
has a form body or no content type: SvelteKit refuses those from another origin, which until 2026-12-24 made
`POST /api/v1/bookings/<token>/cancel` answer 403 on the deployed site for any client that sent no content type.

The operations (`src/lib/server/agent-api.ts`, run by `src/lib/server/orders.ts`): `get_business_info`,
`check_service_area`, `get_quote`, `request_booking`, `get_booking`, `reschedule_booking`, `cancel_booking`, and `list_my_bookings` (signed-in agents only).

- **Prices:** `get_quote` returns a signed `quote_id` (HMAC with `SESSION_SECRET`, valid 14 days) that carries the
  job and its price. `request_booking` re-prices it with `computeQuote` and refuses a forged, lapsed or out-of-date
  one. An agent never sends a price.
- **A person approves, twice.** The agent must send `approved_by_customer: true`. The request is then saved as
  `awaiting_customer`: no calendar event, no owner alert. The customer gets a "Please confirm" email naming the
  assistant, with a confirm link the agent never sees (`/confirm/<token>`; its buttons post, so email scanners
  can't confirm it). Confirmed, it becomes `new` and the owner hears about it as usual, flagged as an AI agent's
  request with a reminder to phone. Unconfirmed, it lapses after 48 hours. One exception: an agent whose person
  signed it in (below) has already been approved from that inbox, so its request is saved as `new` at once, with
  the usual email and private link to the customer and an owner alert that says no confirmation was asked for.
- **The owner page** shows where every request came from (website, chat, or the agent's name), dims requests
  awaiting the customer, and has a **Checked by phone** box for agent requests.
- **Dates:** agents can miscount days (the evals caught "next Tuesday" booked on a Wednesday). An optional
  `preferred_weekday` makes the server refuse a date on another day, and every answer spells the day out
  (`day_text`).
- **Retries:** the same `request_id` (or `Idempotency-Key`) with the same `quote_id`, within a day, returns the same
  booking. Both are required because models make up readable, guessable ids. The agent's manage token is
  derived from the request id, so it can be given back without being stored.
- **Limits:** 20 requests a minute per IP across the API and MCP, and 3 open requests per email (`agents` in
  `config.ts`). Refusals are 4xx with `{error: {code, message}}`, or an MCP tool result with `isError`.
- **Demo:** every answer carries `demo: true` and a notice. No directory listing until launch.
- **The live demo, `/agents/demo`:** for people rather than agents. How an agent finds LessPane (each way in,
  fetched live), how to connect it in Claude, ChatGPT, Gemini, Copilot, Le Chat, Muse or any MCP client (app steps,
  code, what has been checked, links to each maker's current help), scripted conversations whose read-only tool
  calls run live over MCP or HTTP, and a console for the read-only tools. `request_booking` is never sent from the
  page; its answer is shown as an example. Calls count toward the 20-a-minute limit like any agent's.
- **Testing:** unit tests in `src/lib/server/orders.test.ts`; `npm run smoke:agent` (the official MCP client, plus
  `-- --book --log <dev server log>` to book and confirm locally); and the `lesspane-agent` suite in
  [ai-evals](https://github.com/eireford/ai-evals), where Gemini acts as a customer's assistant over MCP.

## AI tooling: what is tested and what is logged

- **`/evals`** shows the last recorded eval results, read from `evals/results/`: `ops.json` is written by
  `npm run evals:ops` itself; `chat.json` is copied by hand from the chat suite's last run in
  [ai-evals](https://github.com/eireford/ai-evals) and says so. Nothing on the page is typed in.
- **Every model call is one log line** (`component: "model-calls"`, `src/lib/server/model-log.ts`), the same shape
  for the chat (Gemini) and the back-office assistant (Claude): assistant, model, trace id, round, outcome (answer,
  tools, blocked, error), tool names, tokens, milliseconds, and for Claude the cost. Never the words, a tool's
  arguments or an IP address.
- **Trace id:** Google's own when Cloud Run supplies one, so the calls group with the request in Cloud Logging;
  `/api/chat` returns it as `trace` and `X-Trace-Id`. A back-office run has one per run (`trace` on the run).
- **Reading them:**
  ```bash
  gcloud logging read 'jsonPayload.component="model-calls"' --project lesspane --freshness 1d \
    --format 'table(timestamp, jsonPayload.assistant, jsonPayload.outcome, jsonPayload.ms, jsonPayload.input_tokens, jsonPayload.output_tokens, jsonPayload.trace)'
  ```
- Gemini calls carry no cost: no price list for it is in the code. Add one beside `assistant` in `config.ts` to get it.

## The screenshot test (`/admin/tests`)

The owner's admin has a **Tests** tab. **Run the screenshot test** opens every page (`testPages` in
`src/lib/server/screenshots/runner.ts`, including the error pages and `/admin` itself) in headless Chromium at
phone (390 px, 2×) and desktop (1280 px) size, two tabs at once, and saves a full-page WebP screenshot of each, up
to 7,000 px tall. A page fails if it answers with the wrong HTTP status (the error pages must say 404) or throws a
script or console error. Progress streams to the page as NDJSON; the run takes about half a minute.

- **Storage:** Firestore on Cloud Run (`test_runs`, plus one `test_shots` document per screenshot, each under the
  1 MiB limit), `.data/test-runs/` locally. Starting a run deletes all but the newest nine, so at most ten are kept.
- **Signing the browser in:** with Google sign-in, the browser gets the session of whoever started the run for this
  site (an AI agent's run photographs the owner pages masked); with the password, it answers the Basic auth
  challenge for `/admin` only (never for the font server), and an agent's run skips the owner pages.
- **Chromium:** the container installs Debian's `chromium` (`Dockerfile`, `CHROME_PATH`), and Cloud Run has 1 GiB
  of memory for it (`cloudbuild.yaml`). Locally, any installed Chromium or Chrome.

## AI agents in the owner pages

An AI agent (for example a coding assistant helping the owner) can read `/admin` and run the screenshot test
without a password or key: it acts as the Google service account `lesspane-agent@lesspane.iam.gserviceaccount.com`,
which has no roles in the project, and sends a Google-signed ID token made for this site only. Agents see
customers' contact details masked, can't change a booking, and can send a `TEST` email to the owner's own address
to check the email path end to end. `npm run admin:agent -- whoami` tries it.
Design, threat model and runbook: [`docs/agent-admin.md`](docs/agent-admin.md).

## Change history on every booking

Each request carries its own record of who changed what: the customer (on the website, in the chat, from their
private link or their confirm email), the owner, the crew, an outside AI agent, or the site itself when an
unconfirmed request lapses. Each line has the time, the kind of actor, the sign-in address when there is one, and
what happened in plain words. The owner's card shows it under a folded **History** line.

- **Where:** `history` on the request (`src/lib/server/store.ts`), written in the same Firestore transaction as the
  change. At most 50 lines are kept. Requests made before 0.13.0 have none.
- **Rule:** lines are only added. `updateRequest` and `setRequestStatus` take the change to record; nothing edits
  or removes a line.
- **Who sees it:** the owner in full; an AI agent with people's addresses masked; the crew not at all.

## Operations basics

- **Health:** `GET /health` answers `{ok, version, env}` and touches no storage. Uptime checks and the build read it.
- **After every deploy:** the build runs `scripts/deploy-check.mjs` against the service it just deployed: the
  version and environment at `/health`, ten pages, the private pages refusing a stranger, the security headers,
  and one price asked three ways (page, HTTP API, MCP) that must agree. It never books. By hand:
  `node scripts/deploy-check.mjs "$(npm run -s staging:url)" --env staging`.
- **Reporting a security problem:** `/.well-known/security.txt` (RFC 9116; `src/lib/security-txt.ts`).
- **Limits shared by every instance:** the chat's and the agents' API's per-minute and per-day counts live in
  Firestore (`ops_usage`, hashed addresses, two-day expiry), with each instance's own count as the fallback
  (`SharedLimits` in `src/lib/server/assistant/limits.ts`).
- **Keeping and deleting requests** (`src/lib/server/retention.ts`): a finished request (done or cancelled) is
  deleted `retention.finishedMonths` (24, `src/lib/config.ts`) months after its visit day, checked
  whenever the owner page loads, at most 50 a pass; open requests are never deleted by age. The owner can delete
  one finished request sooner from its card (**Delete…**, a tick and a button). Both remove the calendar event and
  log one line with the request's id and who deleted it, never the customer's details.

## The crew's page (`/crew`)

The people who do the cleaning sign in with Google and get one page: today's and tomorrow's confirmed visits (time
window, address with a map link, the customer's name and phone, floors, windows, service, extras, the price to
collect and the customer's notes) and a **Mark done**
button on today's. A confirmed visit from the last seven days that nobody marked done stays at the top of the list. They see everything the job needs, including the customer's name, phone number and the price to collect; they don't see the email address, and `/admin` sends them back to `/crew`.

- **Who:** addresses in `CREW_EMAILS` (comma-separated, any Google account), plus owners. Set it on the Cloud Run
  service like `ADMIN_EMAILS` (see "Google Workspace"); it is checked on every request, so removing an address
  works at once. It needs Google sign-in to be set up; locally the page uses `ADMIN_PASSWORD`.
- **Rules** (`src/lib/server/admin-access.ts`, tested): `crewView` picks the fields shown, so a new field stays
  hidden until it is listed; `crewMayFinish` allows "done" only for a confirmed visit whose day has come.
- **Record:** marking done sets the status and `done_at` / `done_by`, updates the calendar event and logs a line.
  The owner can change the status back in `/admin`.
- **Demo:** `/owner/crew` shows the same list from the made-up sample requests; nothing is saved.

## Showcase mode

LessPane is currently a portfolio prototype, not a live service. `business.showcase.enabled` in `src/lib/config.ts`
adds a "Demo" note to every page, a "Built by" credit and source link in the footer, and tells customers on the
confirmation page and in the confirmation email that no one will come to clean. While it is on, the demo also shows the side
a visitor would otherwise never see:

- **`/owner`, the owner's side:** made-up sample requests (`src/lib/server/demo.ts`, priced by `computeQuote`) in
  the same request cards as `/admin`, the next seven days of the owner's Google Calendar, and the owner's inbox.
  Visitors can confirm or cancel a request and watch the calendar follow (tentative → confirmed → gone). Nothing is
  saved or sent, and it never reads the real store.
- **`/owner/assistant`, the back-office assistant:** Claude works through a sandbox of made-up messages, visits,
  invoices, payments and expenses, and the visitor approves what it proposes. See `docs/operations-demo.md`.
- **What the owner got:** straight after a booking, the thanks page shows the owner's alert email and calendar event
  for that booking. It needs the booking's private token, like the manage link, because it holds contact details.
- **`/trust`:** who can see a booking and how each gets in, what is recorded, what the AI may and may not do, where
  data lives, how a change is released, and what the demo has not been through. Which sign-in is on is read from
  the running server, so the page (and `/built`) can't claim Google sign-in on a copy that uses the password.
- **`/built`, how it's built:** the flow of one booking, the engineering under it, the stack, and links to the
  source and the assistant's evals.

The emails and calendar events on these pages come from the code that sends them (`src/lib/server/messages.ts`,
`src/lib/calendar-event.ts`). These pages return 404 when showcase mode is off. Set it to `false` at launch.

## Before the pilot

- [ ] Confirm the estimated prices against local competitor quotes, and set the service-area ZIP list, in `src/lib/config.ts`
- [ ] Replace placeholder copy on the price page (what's included, when payment is due)
- [ ] Set `OWNER_EMAIL`, and verify `lesspane.com` as a sending domain in Resend

## Deploy to Google Cloud

The app has its own Google Cloud project, **`lesspane`** (billed to the "primary" billing account).
One-time setup is already done:

| Resource | Value |
| --- | --- |
| APIs | Run, Cloud Build, Artifact Registry, Firestore, Secret Manager |
| Container registry | `us-west1-docker.pkg.dev/lesspane/lesspane` |
| Firestore | `(default)` (production) and `staging` databases, Native mode, `us-west1` |
| Firestore backups | Production: daily (kept 7 days), weekly on Sunday (kept 14 weeks), point-in-time recovery (7 days). Staging: daily (kept 7 days). See "Backups and restoring" |
| Secrets | `lesspane-admin-password`, `lesspane-staging-admin-password` (random; read them with the command below) |
| Runtime account | `lesspane-run@`: Cloud Datastore User; Secret Accessor on its own secrets only |
| Deployer account | `lesspane-build@`: Run Admin, Artifact Registry Writer, Log Writer, Storage Object Viewer, Service Account User on `lesspane-run` |
| GitHub | `eireford/lesspane`, linked through the Cloud Build connection `lesspane-github` |

Your gcloud default project may be a different one, so pass `--project lesspane` to every command.

### Staging and production

| | Staging | Production |
| --- | --- | --- |
| Address | unlisted (`npm run staging:url`) | https://lesspane.com |
| Cloud Run service | set by the trigger, `_SERVICE` | `lesspane` |
| Firestore database | `staging` | `(default)` |
| Admin secret | `lesspane-staging-admin-password` | `lesspane-admin-password` |
| Deploys when | you push to `main` (trigger `lesspane-staging`) | you push a `v*` tag (trigger `lesspane-production`) |

Staging sends `X-Robots-Tag: noindex` so it stays out of search results.

The feature tour is a page of the app, `/deck` (`src/routes/deck/+page.svelte`), with its prices and numbers read
from `src/lib/config.ts`. An older copy as a Claude Slides deck, for presenting or exporting to PDF or PowerPoint, is at
https://claude.ai/artifact/XaSD4ek8sxbtncPPzrBVJG; it is not linked from the site and its numbers are not kept up to date.

Release to production after checking staging:

```bash
# bump "version" in package.json in the pull request, merge it, then tag that commit:
git tag vX.Y.Z && git push origin vX.Y.Z
```

Set the owner alert address once per service (deploys keep it):

```bash
gcloud run services update lesspane --project lesspane --region us-west1 \
  --update-env-vars OWNER_EMAIL=you@example.com,EMAIL_FROM="LessPane <hello@lesspane.com>"
```

Admin password for the deployed `/admin` page (use `lesspane-staging-admin-password` for staging):

```bash
gcloud secrets versions access latest --secret lesspane-admin-password --project lesspane
```

Emails are logged to Cloud Logging until Resend is set up. To turn them on:

```bash
printf 're_your_resend_key' | gcloud secrets create lesspane-resend-api-key --data-file=- --project lesspane
gcloud secrets add-iam-policy-binding lesspane-resend-api-key --project lesspane \
  --member serviceAccount:lesspane-run@lesspane.iam.gserviceaccount.com --role roles/secretmanager.secretAccessor
```

then append `,RESEND_API_KEY=lesspane-resend-api-key:latest` to the `--update-secrets` line in `cloudbuild.yaml`.

Also: set a **billing budget with alerts** before sharing the link.

### Backups and restoring

Set up on 2026-12-25 with `gcloud`; none of it is in the build files, so a new project needs the commands below.

| Database | What | Kept |
| --- | --- | --- |
| `(default)` (production) | Daily backup | 7 days |
| `(default)` (production) | Weekly backup, Sunday | 14 weeks (the most Firestore allows) |
| `(default)` (production) | Point-in-time recovery: any minute can be read back or restored | 7 days |
| `staging` | Daily backup | 7 days |

A request deleted from the app stays in these copies until they lapse, at most 14 weeks. The privacy page says so
(`retention.backupWeeks` in `src/lib/config.ts`); change the weekly schedule and that number together.

```bash
# See the schedules and the backups that exist
gcloud firestore backups schedules list --project lesspane --database='(default)'
gcloud firestore backups list --project lesspane

# Put a backup back. A restore always makes a NEW database; it never writes over the live one.
gcloud firestore databases restore --project lesspane \
  --source-backup=projects/lesspane/locations/us-west1/backups/BACKUP_ID \
  --destination-database=restored-YYYYMMDD

# Or copy production as it stood at a minute in the last 7 days
gcloud firestore databases clone --project lesspane \
  --source-database='projects/lesspane/databases/(default)' \
  --snapshot-time='2026-12-25T21:00:00Z' --destination-database=restored-YYYYMMDD
```

Then either copy the lost documents across by hand, or point the service at the restored database and delete the
damaged one later: set `_FIRESTORE_DATABASE` on the Cloud Build trigger (each deploy writes `FIRESTORE_DATABASE`
from it) and deploy again. The runtime account's role covers every database in the project, so no new permission
is needed. A database made by a restore has no backup schedules of its own; add them.

To set the same thing up again:

```bash
gcloud firestore backups schedules create --project lesspane --database='(default)' --recurrence=daily --retention=7d
gcloud firestore backups schedules create --project lesspane --database='(default)' --recurrence=weekly --day-of-week=SUN --retention=14w
gcloud firestore backups schedules create --project lesspane --database=staging --recurrence=daily --retention=7d
gcloud firestore databases update --project lesspane --database='(default)' --enable-pitr
```

### Costs

At prototype traffic everything stays inside Google Cloud's free allowances (the screenshot test's 1 GiB of
memory counts only while an instance runs, and its ten runs take tens of MB of Firestore); the domains (about $20 a year each)
are the real cost. Two guards are in place:

- **Image cleanup**: Artifact Registry keeps the 10 newest images per service and deletes others after 30 days
  (`infra/artifact-cleanup.json`; reapply with `gcloud artifacts repositories set-cleanup-policies lesspane
  --location us-west1 --project lesspane --policy=infra/artifact-cleanup.json --no-dry-run`).
- **Budget alert**: "LessPane monthly", $10 on the "Personal Eire Ford" billing account (moved from the closed `primary` account 2026-12-04), filtered to this project. It emails
  the billing account's admins at 50%, 90% and 100% of actual spend and when the forecast passes 100%.

### Domains

Both domains are registered at Squarespace Domains, which also hosts their DNS. Each is mapped to its
Cloud Run service with Cloud Run domain mapping, which provides managed HTTPS certificates.
`www.` is mapped on both, too.

DNS records at Squarespace (same for both domains; the Squarespace default A and `www` records are removed):

| Host | Type | Data |
| --- | --- | --- |
| `@` | A | `216.239.32.21`, `216.239.34.21`, `216.239.36.21`, `216.239.38.21` |
| `@` | AAAA | `2001:4860:4802:32::15`, `2001:4860:4802:34::15`, `2001:4860:4802:36::15`, `2001:4860:4802:38::15` |
| `www` | CNAME | `ghs.googlehosted.com.` |
| `@` | TXT | `google-site-verification=…` (proves ownership to Google; keep it) |

## Google Workspace

LessPane uses the **wedocompute.com** Google Workspace for four things. Each is off until configured, and none
can lose a booking: failures are logged.

| Feature | Setting (Cloud Run env var) | Status |
| --- | --- | --- |
| Owner alerts, subject starting `[LessPane]` (`[LessPane staging]` on staging): new request; an AI agent's request waiting for the customer, and declined by them; rescheduled; cancelled; a customer email that failed to send | `OWNER_EMAIL=eire@wedocompute.com` | set on both services; Workspace routing also delivers them to eireford@gmail.com (hub `docs/notifications.md`) |
| Send email through Gmail, from hello@lesspane.com | `GMAIL_USER=eire@wedocompute.com`, `EMAIL_FROM=LessPane <hello@lesspane.com>` | after setup below |
| Bookings on Google Calendar (tentative until confirmed; moved on reschedule; removed on cancel) | `CALENDAR_ID` (default: primary calendar of `CALENDAR_USER`, default `GMAIL_USER`) | after setup below |
| Google sign-in for `/admin` | `GOOGLE_CLIENT_ID`, secret `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS=eire@wedocompute.com`, secret `SESSION_SECRET` | `ADMIN_EMAILS` and `SESSION_SECRET` set; client after setup below |

How it connects: Gmail and Calendar calls run as `lesspane-run@lesspane.iam.gserviceaccount.com` using **keyless
domain-wide delegation** (`src/lib/server/google.ts`): the service account signs a short-lived token naming the
Workspace user, through the IAM Credentials API. No key files exist.

### One-time setup

1. **Let the service account sign its own tokens** (Google Cloud):
   ```bash
   gcloud iam service-accounts add-iam-policy-binding lesspane-run@lesspane.iam.gserviceaccount.com --project lesspane --member=serviceAccount:lesspane-run@lesspane.iam.gserviceaccount.com --role=roles/iam.serviceAccountTokenCreator
   ```
2. **Domain-wide delegation** (admin.google.com → Security → Access and data control → API controls → Manage
   domain-wide delegation → Add new): the service account's client ID (`gcloud iam service-accounts describe
   lesspane-run@lesspane.iam.gserviceaccount.com --format='value(oauth2ClientId)'`), scopes
   `https://www.googleapis.com/auth/gmail.send,https://www.googleapis.com/auth/calendar.events`.
3. **lesspane.com mail in Workspace** (admin.google.com → Account → Domains → Manage domains → Add a domain →
   lesspane.com as a **secondary domain**, verify it with the TXT record it shows). Then Directory → Users →
   eire@wedocompute.com → Add alternate email: `hello@lesspane.com`. In Gmail as eire@wedocompute.com:
   Settings → Accounts → Send mail as → Add `LessPane <hello@lesspane.com>`.
4. **lesspane.com DNS at Squarespace**: MX `@` → `1 smtp.google.com`; replace the TXT `v=spf1 -all` with
   `v=spf1 include:_spf.google.com ~all`; DKIM TXT at `google._domainkey` from admin.google.com → Apps → Gmail →
   Authenticate email (domain lesspane.com); DMARC TXT at `_dmarc`: `v=DMARC1; p=none; rua=mailto:hello@lesspane.com`.
5. **OAuth client for /admin sign-in** (console.cloud.google.com, project lesspane → Google Auth Platform):
   app name LessPane, audience External, publish; Clients → Create client → Web application, redirect URIs
   `https://lesspane.com/auth/callback`, and the staging address followed by `/auth/callback`. Then:
   ```bash
   printf '%s' 'CLIENT_SECRET' | gcloud secrets create lesspane-google-client-secret --data-file=- --project lesspane
   gcloud secrets add-iam-policy-binding lesspane-google-client-secret --project lesspane --member=serviceAccount:lesspane-run@lesspane.iam.gserviceaccount.com --role=roles/secretmanager.secretAccessor
   ```
6. **Turn it on** (per service, kept across deploys):
   ```bash
   gcloud run services update "$STAGING_SERVICE" --project lesspane --region us-west1 \
     --update-env-vars GMAIL_USER=eire@wedocompute.com,EMAIL_FROM="LessPane <hello@lesspane.com>",GOOGLE_CLIENT_ID=CLIENT_ID \
     --update-secrets GOOGLE_CLIENT_SECRET=lesspane-google-client-secret:latest
   ```
   Repeat for `lesspane` (production) after staging works.

## Look and feel

Everything is a pencil sketch with watercolor color on a white page: the house front for the floors step, a
plan view for the sides step, and each side's wall, floor by floor, for the window steps (`LayoutSketch.svelte`).
Lines get a slight hand-drawn wobble from SVG filters, and dirt is pencil hatching (`SketchDefs.svelte`).
Headings and prices use the Patrick Hand font from Google Fonts.

## Deliberately left out

Accounts, online payments, a live availability calendar, the washer app, recurring plans,
service worker / offline mode / push, and reviews. See the prototype spec.

When it's time for offline support, add `@vite-pwa/sveltekit` to generate a service worker.
