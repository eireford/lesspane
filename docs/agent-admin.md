# AI agents in the owner pages

LessPane's owner pages (`/admin`) can be used by an AI agent, such as a coding assistant helping the owner, without
the agent ever holding a password or a key. The agent acts as a Google service account, proves it with an ID token
Google signs, and gets a narrow, read-mostly view. This page is the design, the threat model and the runbook.

## What an agent may do

| | Owner | Agent |
| --- | --- | --- |
| Read the requests (`/admin`, `/admin/api/requests`) | yes | yes, with contact details masked |
| Read the screenshot test's runs (`/admin/tests`, `/admin/api/test-runs`) | yes | yes |
| Start the screenshot test (`POST /admin/tests/run`) | yes | yes |
| Send a `TEST` email to the owner's own address (`POST /admin/api/test-email`) | yes | yes |
| See screenshots of the owner pages | yes | only from runs it started (taken with masked data) |
| Change a request's status, mark a phone check (form actions) | yes | no: 403 |
| Anything else under `/admin` that isn't a read | yes | no: 403 |

Masked means: name to its first letter, email to its first letter and domain, phone to its last two digits, street
address hidden, the free-text notes hidden (only their length shown), and the hashes of customers' private links
dropped. The job itself (ZIP, house, service, price, dates, status, source) is left as is: that's what an agent
needs to check the site is working.

The rules are one list, `AGENT_RULES` in `src/lib/server/admin-access.ts`, matched on method and path. Form
actions post to `/admin?/…`, so they never match. `GET /admin/api/whoami` shows a caller what it may do.

## How the agent proves who it is

1. The agent is the service account `lesspane-agent@lesspane.iam.gserviceaccount.com`. It has no roles in the
   project: it can't read Firestore, secrets or anything else in Google Cloud. It has no keys.
2. A person allowed to act as it (today Eire, with `roles/iam.serviceAccountOpenIdTokenCreator` on that one
   account) asks Google's IAM Credentials API for an ID token: `generateIdToken` with the site's address as the
   audience and `includeEmail: true`. That role can mint ID tokens only, not access tokens.
3. The token goes in `Authorization: Bearer <token>`. It's a JWT signed by Google (RS256) and lasts one hour.
4. The site (`src/lib/server/agent-token.ts`) checks, in order:
   - the header says RS256 and names a key ID;
   - the signature, against Google's published keys (fetched and cached by `google-auth-library`);
   - the issuer is Google;
   - the audience is this site's own address (`ADMIN_AGENT_AUDIENCE`), and that address is the one the request
     came to, so a token made for staging (lesspane.net) is refused by production (lesspane.com) and the other way;
   - it was issued no more than five minutes in the future, is unexpired, and lives no longer than an hour and five
     minutes;
   - the email is verified, is a service account, and is listed in `ADMIN_AGENTS`.
5. A request with a bearer header is either let in as an agent or refused with an RFC 6750 error
   (`401 invalid_token` or `403 insufficient_scope`). It never falls through to another way in.

Nothing secret is stored by the site or the agent: the site keeps a list of account names, and the token is fetched
fresh for each session and never written down.

## The screenshot test, started by an agent

The test's own headless browser signs in as whoever started the run. For an agent that's an agent session, so the
owner pages it photographs show masked data, and the run is recorded as `by lesspane-agent@…`. Where the site uses
the password instead of Google sign-in (locally), an agent's run skips the owner pages rather than borrow the
owner's access.

## Audit trail

- **The site:** every agent request, let in or refused, writes one JSON line (`component: "admin-access"`,
  severity NOTICE or WARNING, method, path, account, reason). In Cloud Logging:
  `jsonPayload.component="admin-access"`. The token is never logged; the Google library's own error messages
  contain the token, so they're replaced with short reasons.
- **Google Cloud:** each token Google mints is an IAM Credentials call by the person who asked, visible in the
  project's audit logs once Data Access logging is on for IAM Credentials.

## Threat model, briefly

| Risk | What stops it |
| --- | --- |
| A stolen token | It works on one site, for an hour, read-only, with customers masked. |
| A token for staging used on production | Audience check, plus the configured audience must equal the request's own address. |
| Someone else's Google account or service account | Only accounts in `ADMIN_AGENTS`, and only service accounts. |
| A forged or altered token | Google's signature; RS256 only (`none` and HMAC refused). |
| An agent changing bookings or emailing customers | Agent rules allow reads, the screenshot test and a test email that can only go to `OWNER_EMAIL`. |
| The agent seeing who customers are | Masked in the page, the JSON API and its own screenshots; owner screenshots refused. |
| A leaked key file | There isn't one: the account has no keys. |

Not covered: someone who can already act as the agent can read the masked list. To stop that, remove them from the
service account's IAM policy (below).

## Runbook

**Use it** (from the repo, signed in to gcloud as someone allowed to act as the agent):

```bash
npm run admin:agent -- whoami            # staging; add --prod for lesspane.com
npm run admin:agent -- requests
npm run admin:agent -- test              # the screenshot test; exits 1 if a page fails
npm run admin:agent -- runs [<run id>]
npm run admin:agent -- email             # a TEST email to the owner; then look for its subject in the inbox
npm run admin:agent -- get /admin/api/test-runs
```

Locally: start the dev server with `ADMIN_AGENTS=lesspane-agent@lesspane.iam.gserviceaccount.com` and
`ADMIN_AGENT_AUDIENCE=http://localhost:5173`, then add `--site http://localhost:5173`.

**Let someone else act as the agent:**

```bash
gcloud iam service-accounts add-iam-policy-binding lesspane-agent@lesspane.iam.gserviceaccount.com \
  --project lesspane --member user:<them> --role roles/iam.serviceAccountOpenIdTokenCreator
```

**Turn it off:** remove the IAM binding above (stops new tokens within minutes), or empty `_ADMIN_AGENTS` in
`cloudbuild.yaml` and deploy (the site refuses every agent). Tokens already issued die within the hour either way.

**Give agents more:** add a rule to `AGENT_RULES` with a test in `admin-access.test.ts`, and a line to the table at
the top of this page. Keep changes to customers' bookings with the owner.
