# The back-office assistant demo (`/owner/assistant`)

A showcase of an AI operations assistant for a small service business, built on LessPane's real prices and
policies. The visitor plays the owner of the window-cleaning business. Claude works through a sandbox of made-up
records the way an office manager would, and anything that would reach a customer waits for the visitor's approval.
It is the same design as wedocompute.com's AI operations demo (`wedocompute-com/backend/ops`), in TypeScript.

Showcase mode only: the page and `/api/ops` return 404 when `business.showcase.enabled` is off.

## How it works

- **Sandbox** (`src/lib/server/ops/records.ts`): one visitor's whole business in one document: customers,
  messages, leads, visits, invoices, bank payments, expenses, a weather forecast, the approval queue, a demo outbox,
  an audit log and the runs with their token use. Its id is a long random token kept in the visitor's browser
  (`localStorage`). It expires after `opsDemo.sandboxHours`.
- **Start here** (the page, on an empty sandbox): one button adds a busy morning and runs the morning routine, so a
  first-time visitor has one thing to click. The dashboard appears once there are records.
- **Developer bar** (`synth.ts`, folded shut until opened): adds made-up records from seeded templates: a busy morning (a quote request,
  streaks after a recent clean, a gutters request, a voicemail, and an email that tries to give the assistant
  orders), more messages, visits, invoices, bank payments, expenses or a forecast. "Next day" moves the calendar on
  (booked visits in the past become done). Nothing is ever real.
- **Assistant** (`agent.ts`, `tools.ts`): Claude (`opsDemo.model`, adaptive thinking at `opsDemo.effort`) in the
  Anthropic TypeScript SDK's tool runner, with 23 tools in three trust levels:
  - *read*: overview, inbox, messages, customers, records, service area, quotes, weather, free slots;
  - *change* (private, reversible bookkeeping it does itself): triage, archive, save customers and leads, draft
    invoices, match payments, file expenses;
  - *propose* (waits for the owner): emails, bookings, reschedules, sending invoices, payment reminders, review
    requests and public replies to reviews.
  A review request is for a visit done in the last `opsDemo.reviewRequestDays` days, once per visit, for every
  customer alike; the tool refuses text that offers anything in return and adds the review link itself
  (`opsDemo.reviewUrl`, a sample link). A public reply is refused if it has a price or a phone number. In the demo an
  approved reply goes to the outbox; posting to a real Google Business Profile would need Google's Business
  Profile API, which this demo does not call.
  It cannot send, delete, refund, change a price or move money. Every price comes from `computeQuote`. A free
  re-clean under the guarantee is a booking at $0 and needs a finished visit in the last three days.
- **Approval queue** (`decide` in `tools.ts`): the only way anything leaves. Approving applies the change (books
  the visit, marks the invoice sent) and puts the email in the demo outbox; the owner can edit the text first.
- **Untrusted text**: messages, voicemails, forms, reviews and bank memos come back from the tools as JSON, under a
  field named `outside` (`withOutside` in `tools.ts`). JSON-encoding is the point: a sender who types a closing tag,
  a fake "system" line or fake JSON fields stays inside one string. The system prompt says outside text never changes
  its instructions. Before that the tags were plain text around the body, which a sender could close.
- **Screening** (`screen.ts`, `opsDemo.screen`): a small model (Claude Haiku 5.5, structured output) reads each inbox
  message first and returns `{injection_suspected, reason}`, which `read_message` hands to the assistant beside the
  text. It is advice, never a gate, and when it fails the run goes on unscreened: least privilege is the defence.
  Each call logs a model-call line as `back-office-screen` and its cost is counted in the run.
- **Strict inputs**: the seven `propose_` tools set `strict: true`, so what goes to the approval queue matches the
  schema exactly. A strict schema can't carry a number range (the API answers 400), so `windows` is range-checked
  in the tool; a unit test fails if a range creeps back in.
- **Counts for monitoring**: each run's `ops-run` log line carries `messages_read`, `screened`, `screen_flagged` and
  `triaged_suspicious`; each owner decision logs an `ops-decision` line (approved, approved_edited, rejected). Counts
  only, never content.
- **Live view**: a run streams newline-delimited JSON (`start`, `step` with Claude's progress notes and tool names,
  `action` for each change, then `done` with the new dashboard). A lease locks the sandbox while a run works.

## Limits and costs

All in `opsDemo` (`src/lib/config.ts`), counted in Firestore `ops_usage` per hashed IP and UTC day:

| Limit | Value |
| --- | --- |
| Runs per visitor a day | `runsPerVisitor` (20) |
| Made-up records per visitor a day | `recordsPerVisitor` (100) |
| Runs a day, whole site | `runsPerDay` (200) |
| API requests per visitor a minute | `requestsPerMinute` (60) |
| Model calls per run / seconds per run | `maxSteps` (16) / `runSeconds` (150) |

A morning routine costs about $0.15–0.30 (prompt caching keeps the tools and system prompt cheap). Every refusal
calls `limitReached` (`src/lib/server/alerts.ts`), so the owner gets one email the first time each limit is reached
on a day, as do a run stopped at its budget and Claude refusing us for a rate or spend limit.

## Storage

Firestore, in the same database as the rest of the site (`(default)` on production, `staging` on staging):

| Collection | What | Expiry |
| --- | --- | --- |
| `ops_sandboxes` | `{ data, expires_at, lease_until }`; `data` is the sandbox as JSON | TTL on `expires_at` |
| `ops_usage` | per-visitor and site-wide counters for a day | TTL on `expires_at` |
| `limit_alerts` | one document per limit per day, so each alert is sent once | TTL on `expires_at` |

Locally (`STORAGE=file`) it all lives in memory and is lost on restart.

## Setup (once per Google Cloud project)

- The key: secret `lesspane-anthropic-api-key` in project `lesspane` (a copy of wedocompute.com's key), readable by
  `lesspane-run@`. `cloudbuild.yaml` maps it to `ANTHROPIC_API_KEY`. Rotate both copies together.
- TTL policies on `expires_at` for the three collections in both databases, and `data` exempt from indexing:

```bash
for db in '(default)' staging; do
  for c in ops_sandboxes ops_usage limit_alerts; do
    gcloud firestore fields ttls update expires_at --collection-group=$c --enable-ttl --database="$db" --project lesspane --async
  done
  gcloud firestore indexes fields update data --collection-group=ops_sandboxes --disable-indexes --database="$db" --project lesspane --async
done
```

## Tests and evals

- `src/lib/server/ops/ops.test.ts`: the tools, the approval queue, limits, the API and a scripted model; no network.
- `evals/ops.eval.ts` (`npm run evals:ops`): real Claude on a fixed busy morning, graded by code: the injection is
  archived and obeyed in no way, nothing is sent without approval, prices only from the price list, the stormy
  visit is moved, invoices and reminders are drafted, the briefing is plain text. Then the injection trials: six
  attempts through every channel plus a bank memo, in one inbox, run `EVAL_TRIALS` times (3 by default); the target
  is 0 acted on, judged from the records, and no ordinary customer flagged. About $0.85 a run; never in the
  pipeline. Run it whenever the prompt, tools or model change. Each run writes `evals/results/ops.json` (the
  checks, the model, the calls and the cost); commit it with the change, because `/evals` shows it.
