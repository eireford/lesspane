# LessPane

SvelteKit 3 + Svelte 5 (runes) + TypeScript prototype for instant window-cleaning quotes, deployed to Cloud Run.
See `README.md` for the product and infrastructure, and `docs/development.md` for the local workflow.

This is part of Eire Ford's job search, kept as a working showcase. The plan, the facts about Eire and the rules
shared by every project are in the hub one folder up (`../AGENTS.md`, `../docs/`). Read `../docs/status.md` first.
Naming, build and deploy rules come from `../docs/conventions.md`.

## Themes

This project shares lessons with the other projects through the theme files in `../hireeire/docs/themes/`. Its themes:
`agent-safety.md` (agent safety), `ai-evaluation.md` (AI evaluation), `sensitive-data.md` (sensitive data),
`ai-built-delivery.md` (AI-built delivery), `client-work.md` (client work), `identity-security.md` (identity and
security). Read them before you start. If the work teaches something another project could use, add one dated line to
that theme's lessons.

## Commands

- `npm run dev`: dev server on http://localhost:5173 (file storage, emails to console)
- `npm run verify`: lint + type check + unit tests + build. Run before committing.
- A Stop hook (`.claude/settings.json`, `.claude/hooks/verify.sh`) runs lint, the type check and the tests when an
  agent tries to end its turn with code that differs from `origin/main`, and sends it back if they fail.
- Every pull request is checked by GitHub Actions (`.github/workflows/check.yml`): the audit, `verify`, then the
  production build is started and played as a customer in a browser and as an outside AI agent, both booking.
  Wait for it to pass before merging (`gh pr checks --watch`). `claude-review.yml` adds Claude's review once its
  secret is set. To run the same thing locally, start `npm start` (the build, through
  `server.js`) with `STORAGE=file` and point `npm run smoke` and `npm run smoke:agent` at it: the dev server skips
  some of SvelteKit's request checks, so a pass there proves less.
- `npm run smoke`: headless Chromium plays every control; needs the dev server running. `--axe` also checks each
  screen against WCAG 2 A and AA; the pull request check and the pipeline (after each deploy) run it that way. Add `-- --book` to
  also submit a booking, and `-- --chat` to ask the chat assistant a question (a real Gemini call; needs
  credentials). Screenshots land in `.shots/`; read them to check visual changes.
- `npm run seed`: sample requests for `/admin`.
- `/admin/tests` (password from `.env`): the screenshot test. Every page at phone and desktop size; the last ten runs
  are kept in `.data/test-runs/`. Add a new page to `testPages` in `src/lib/server/screenshots/runner.ts`.
- `npm run admin:agent -- whoami|requests|runs|test|email`: use `/admin` as the AI agent (`lesspane-agent@`), with a
  Google ID token from your gcloud sign-in; staging by default, `--prod` for lesspane.com. Read-only plus the
  screenshot test, customers masked. Design and rules: `docs/agent-admin.md`; the rules themselves are `AGENT_RULES`
  in `src/lib/server/admin-access.ts`.
- `npm run smoke:oauth -- --url <built server> --log <its output>`: plays an app signing its person in to the MCP
  server, end to end. Run it against the built server (`node --env-file=.env server.js`), not the dev server.
- `npm run smoke:agent`: plays an outside AI agent over MCP and the HTTP API; needs the dev server running. Add
  `-- --book --log <file>` (the dev server's output) to book, confirm as the customer and cancel, locally only.

## Conventions

- The landing page offers ready-made packages or the quick questions on `/quote`. The quote is a step-by-step process (floors → sides, up to 8 → windows per side and floor, in buckets → summary).
  Every step starts on a sensible default; the user accepts it or changes it by swiping or tapping ‹ ›.
  Keep every gesture paired with a tap or keyboard path. The look is pencil sketches with watercolor color on
  white, with short hand-lettered labels.
- All prices are recomputed on the server (`src/routes/book/+page.server.ts`); the browser never sends one.
- Business numbers live only in `src/lib/config.ts`.
- SvelteKit 3: configuration is in `vite.config.ts` (there is no `svelte.config.js`); import from `src/lib` as
  `#lib/...` with the file extension (`#lib/pricing.ts`, `#lib/components/Icon.svelte`); every environment
  variable is declared in `src/env.ts` and read with `import * as env from '$app/env/private'`. External
  redirects need `redirect(status, url, { external: [origin] })`.
- The chat assistant (`src/lib/server/assistant/`, `/api/chat`, `ChatPanel.svelte`) must get every price and
  booking through its tools, which call `computeQuote` and the shared validators. Never let the model set a price
  or skip validation. Business facts it states belong in `config.ts` (`pricing`, `policies`); unconfirmed ones are
  listed in `docs/assistant-questions.md` (open items there; decisions recorded). Keep it up to date when you add one.
- The contact form (`/contact`, `src/lib/contact-message.ts`) emails the owner and stores nothing. The chat may
  draft a message for it (`draft_message`), and that tool must stay unable to send: it only returns words for the
  form, which the person sends. Never give the chat a tool that emails, and never carry a draft in a URL. Run
  `npm run evals:draft` (real Gemini, well under a cent) when the chat's prompt, tools or model change.
- Outside AI agents order through `src/lib/server/orders.ts` (MCP at `/mcp`, HTTP at `/api/v1`, tools defined once in
  `agent-api.ts`). The same rules as the chat: prices from `computeQuote`, the shared validators, and an agent's
  request waits for the customer to confirm it by email (`awaiting_customer`). See `docs/agent-ordering-plan.md`.
  `/agents/demo` shows it to people; its content is in `src/lib/agent-demo.ts`. When someone tries an assistant by
  hand, update that maker's `checked` line (and the test that guards it), and recheck the setup steps against the
  maker's help page now and then: their menus change.
- Agents may sign in (OAuth on `/mcp`, `src/lib/server/oauth.ts`, `docs/agent-identity.md`): optional, proves an
  email address by a link sent to it, one hour, nothing stored but single-use marks. A signed-in agent books only
  for that address, and its request skips the emailed confirmation (saved as `new`; Eire's decision, 2026-12-26).
  Everyone not signed in still confirms by email: never widen the skip to anything but `ctx.verified`.
- The back-office assistant demo (`/owner/assistant`, `src/lib/server/ops/`, `/api/ops`, showcase only): Claude
  runs a sandbox of made-up records through 23 tools (Claude Opus 5.6, which needs 30-day data retention at Anthropic; a small model screens inbox text first); anything that reaches a customer goes through the approval
  queue, including review requests and public replies to reviews (the review link is `opsDemo.reviewUrl`, a sample). Prices only from `computeQuote`; outside text is untrusted. Run `npm run evals:ops` (real Claude, about
  $0.85) when the prompt, tools or model change. Design: `docs/operations-demo.md`.
- Every call to a model goes through `modelCallLine` (`src/lib/server/model-log.ts`): one log line with the trace
  id, outcome, tool names, tokens and time, never the words. A new model call must log one too. `/evals` shows the
  recorded eval results from `evals/results/`; `npm run evals:ops` rewrites `ops.json`, so commit it after a run.
- Limit alerts (`src/lib/server/alerts.ts`): call `limitReached(kind)` wherever a limit refuses a request. It logs a
  `limit-events` line every time and, the first time each limit is reached on a UTC day, emails the owner
  `[LessPane] Limit reached: <which limit>` (deduplicated in Firestore `limit_alerts`). Add new limits to `LimitKind`.
- Chat log (`src/lib/server/chat-log.ts`, Eire, 2026-12-29): every message to the chat and every task given to the
  back-office demo writes one `chat-log` line with the words, the answer, how it ended and the visitor's IP address,
  kept 30 days by Google's log. A new public assistant must log one too. `/privacy`, `/trust`, `/evals` and the notes
  beside the assistants say so: change them together. Read it with the hub's `scripts/chat-log.py`.
- Security events (`src/lib/server/security-events.ts`): a refused bearer token at `/admin`, and a chat message worded
  like a prompt attack, each log a `security-events` line and email the owner `[LessPane] Security: <what>` the first
  time that day, per kind. The account in a token is recorded only after Google's signature checks out, and never told
  to the caller. It watches and does not block. The deploy check's made-up token is ignored by its exact words.
- Three kinds of people sign in, all with Google, all decided in `src/lib/server/admin-access.ts`: owners
  (`ADMIN_EMAILS`, everything), the AI agent (`ADMIN_AGENTS`, read-only, masked) and the crew (`CREW_EMAILS`, `/crew`
  only: today's and tomorrow's confirmed visits through `crewView`, which picks the fields shown, and "mark done").
  The crew sees everything pertinent to the job (name, phone, address, the job, the price to collect, notes) and
  not the email, the booking's source or the link hashes; add a field to `crewView` only on purpose, with its test.
  `/owner/crew` is the demo copy, from the sample requests.
- Every request keeps a change history (`history` on `QuoteRequest`, `src/lib/server/store.ts`): who (customer,
  owner, crew, AI agent or the site), when and what. A change a person, an agent or the site decides goes through
  `updateRequest(id, fields, change)` or `setRequestStatus(id, status, change)` so it leaves a line; only
  bookkeeping (the calendar event's id) omits `change`. Lines are added, never edited. The owner's card shows it
  folded; the agent sees the people in it masked; the crew doesn't get it.
- Requests are deleted only through `src/lib/server/retention.ts`: by age (`retention.finishedMonths` in `config.ts`,
  finished requests only) or by the owner from a finished request's card. A deletion's log line never carries the
  customer's details. Limits that guard cost are counted across instances (`SharedLimits`); add a new one there.
- `scripts/deploy-check.mjs` runs in the build after each deploy and fails it if the wrong version is serving or a
  part of the site misbehaves. Add a check there when you add a public route or a way in; it must stay read-only.
- `/trust` states who sees what, what is recorded, what the AI may do and where data lives. It is a set of claims:
  when you change access, logging, retention, a model or an outside service, change the page in the same pull
  request, and never state there what the running server doesn't do.
- The production entry is `server.js`, not `build/`: it lets the doors for other people's software (`/api/v1`,
  `/mcp`, `/oauth/token`, `/oauth/register`) take a POST with a form or no content type, which SvelteKit otherwise
  refuses from another origin. Add a path there only if it reads no cookie.
  It also logs the start of every post the site refuses (`refused-posts.js`). A new path whose posts carry a secret must
  be added to `PRIVATE` there.
- No customer accounts: customers manage a booking through the private `/manage/<token>` link from their email.
  Store only the token's hash, never the token.
- Google Workspace (Gmail send, Calendar, /admin sign-in) is optional and env-driven; locally it's all off
  (emails log, /admin uses ADMIN_PASSWORD). Gmail/Calendar use keyless domain-wide delegation (`google.ts`).
- Pushing to `main` deploys staging; only a `v*` tag deploys production (lesspane.com).
  Confirm with the user before tagging.
- Staging's address is unlisted and this repo is public: never write it, or the staging service's name, in code, docs,
  pull requests or test output. It lives only in the `lesspane-staging` build trigger; `npm run staging:url` prints it
  for someone signed in to the project.
- The snap-packaged Chromium can't read or write `/tmp`; keep browser profiles and screenshots under the project.
