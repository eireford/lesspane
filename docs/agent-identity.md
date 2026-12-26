# Agent identity: OAuth on the MCP server

Built 2026-12-24. Code: `src/lib/server/oauth.ts` (the rules), `oauth-http.ts`, `src/routes/oauth/`,
`src/routes/.well-known/oauth-*`, `server.js`. Tests: `oauth.test.ts`, the "signed in" block of `orders.test.ts`,
and `npm run smoke:oauth` end to end.

## What it is for

Before this, an outside AI agent was anonymous: it held a booking's token and nothing else. Now an agent's app can
prove **which email address it acts for**, the standard way MCP clients already speak (OAuth 2.1, authorization code
with PKCE; MCP authorization 2025-06-18). Signing in is optional. Every tool that worked without it still does.

## How a person signs in

There are still no customer accounts and no passwords. Identity is what it already was: control of an inbox.

1. The app gets a 401 from `list_my_bookings` and follows it to `/.well-known/oauth-protected-resource`.
2. It registers itself (`POST /oauth/register`; a public client, no secret) and sends its person to `/oauth/authorize`.
3. The person types their email. LessPane emails that address a link, good for 15 minutes.
4. They open it **in the same browser**, read which app is asking and where the answer goes, and press Allow or No.
5. The app trades the code and its PKCE verifier for a token (`POST /oauth/token`), good for one hour.

## What signing in changes, and what it doesn't

| | Anonymous agent | Signed-in agent |
| --- | --- | --- |
| Quote, check a ZIP, ask for a visit | Yes | Yes |
| Whose email a visit can be asked for | Any | Only the signed-in address (`email_mismatch` otherwise) |
| The customer confirms a new visit by email | Yes | **No** (since 0.16.0): the request goes straight to the owner as `new` |
| The customer is emailed a private link to change or cancel | After confirming | At once |
| `list_my_bookings` | 401 | That address's bookings |
| The owner's card | "AI agent" | "AI agent · signed in by the customer" |

Eire decided on 2026-12-26: "Let a signed-in agent skip the emailed confirmation; keep it for everyone who isn't
signed in." The reasoning: signing in already is an emailed approval. The person opened a link sent to that address,
in the browser that asked, and pressed Allow for that app, within the last hour. Asking them to answer a second
email proves nothing more. What stays: the booking can only be for the signed-in address; the customer gets the
usual email with their private link and a line on how to undo it; the owner's alert says no confirmation was asked
for and still says to call; the limit on open requests per address applies; an anonymous agent, or one with a bad
token (refused outright), never skips.

## Design choices

- **Nothing stored but "used" marks.** Client ids, approval links, codes and tokens are values the server signed
  (HMAC, `SESSION_SECRET`, one purpose each). Only the single-use marks for links and codes are stored, in the
  shared counter store. The price: a token can't be revoked early, so it lasts an hour and there are no refresh
  tokens.
- **The link only works in the browser that asked.** Otherwise a stranger could start a sign-in for someone else's
  address from their own app and hope that person presses Allow. A cookie set when the email is typed is
  fingerprinted into the link; another browser sees no buttons, and a posted Allow is refused without spending the link.
- **The app's name is a claim.** The pages and the email say "an app that calls itself…" and show the host the
  answer goes to. Redirect addresses must be https, or http on this computer, and must match what was registered.
- **A bad token is refused outright** (401, `invalid_token`), even for a tool that needs none, so a signed-in app is
  never quietly treated as anonymous. A token made for another site (`aud`) is a bad token.
- **Limits.** Thirty sign-in emails an hour from the whole site (so it can't be used to mail a list of addresses;
  the owner is alerted when it is reached), and an app's name may hold only letters, digits, spaces and a little
  punctuation, so the email can't carry a stranger's link. Three sign-in emails an hour per address (the page says the same thing either way, so it doesn't
  reveal who has asked before); registration, the form and the token endpoint count toward the agents' limit.
- **`server.js`.** SvelteKit refuses form posts from other origins before any route runs. OAuth's token request is
  exactly that, so the production entry relabels the content type for `POST /oauth/token` only. The endpoint uses no
  cookies; every other form keeps the check (`smoke:oauth` tests both).

## Not built

Refresh tokens, revocation, client-ID metadata documents, signing in through an AI platform's own identity
provider, and sign-in for the HTTP API beyond accepting the same bearer token.
