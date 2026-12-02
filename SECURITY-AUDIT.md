# Security audit — thebearing.io (2026-12-02, build v79a)

Full-site audit: 59 worker API routes, auth mechanisms, webhooks, payments,
client pages, secrets. Findings below, ranked. Everything marked **FIXED**
shipped in v79a.

## Critical

**1. Admin auth was spoofable with a single header — FIXED**
`isAdmin()` fell back to trusting a client-supplied `X-Admin-Email` header
with no verification; the baseline admin address is public (in this repo).
Any caller could `curl -H "X-Admin-Email: admin@thebearing.io"` and get the
full admin surface: every booking and guest record, property mutation
(including go-live), partnership records and contracts, credits adjustment,
settings — including **adding their own email to the allowlist** to persist
access. Worse, the "secure" Clerk path called the wrong Clerk endpoint and
never succeeded, so the spoofable header was carrying *all* admin auth.
**Fix:** `isAdmin()` now requires a JWKS-signature-verified Clerk session
JWT (`X-Clerk-Session`) whose user owns an allowlisted email. The header
fallback is removed outright. Admin pages already send this JWT.

**2. /api/members fully unauthenticated — FIXED**
GET returned **every member record** (names, emails, locations, LTV, admin
notes); POST/DELETE let anyone rewrite or delete member records.
**Fix:** list/POST/DELETE are admin-only; a single record is readable only
by the member themself (verified JWT), an admin, or a verified partner of a
property (for guest name/avatar in their inbox — pp-conversations now
passes `&slug=`).

## High

**3. /api/envoy was an open Anthropic proxy — FIXED**
Unauthenticated, forwarded arbitrary bodies (any model, any max_tokens) to
the Anthropic API with the server key → cost-burning and abuse.
**Fix:** model is forced server-side to `claude-sonnet-4-6`, max_tokens
clamped to ≤1500, request body ≤60KB, per-IP rate limit (40 req/10 min).

**4. /api/inbound-email accepted unsigned webhooks — FIXED (action needed)**
Anyone could POST forged "inbound email" JSON: inject messages into guest
conversations, flip partnership stages, pollute unread counters.
**Fix:** svix signature verification (same scheme as the Clerk webhook).
**→ ACTION (Miguel):** copy the inbound webhook's *Signing Secret* from the
Resend dashboard and add it in Cloudflare → Workers → Settings → Variables
as `RESEND_INBOUND_WEBHOOK_SECRET`. Until it's set, unsigned payloads are
still accepted (logged loudly) so inbound mail doesn't break.

**5. RAG index writable by anyone — FIXED**
`/api/index` (POST embed/upsert, DELETE) had no auth → an attacker could
*poison the Envoy's knowledge base* (the assistant would repeat attacker
content to guests as fact) or wipe it. **Fix:** admin-only.

**6. Property itineraries publicly writable — FIXED**
`/api/itinerary` POST had no auth → guest-visible itinerary content could
be defaced. **Fix:** admin-only.

## Medium

**7. Offers readable via guessable IDs — FIXED**
`/api/offer` GET had no auth; `OFR-2026-#####` / `TB-2026-####` are
enumerable → leaked trip dates, rooms, prices, property, booking linkage.
**Fix:** admin, the property's verified partner, or the guest whose
verified email matches the linked booking.

**8. Admin allowlist published to anyone — FIXED**
`/api/settings/allowlist-public` returned all admin emails (reconnaissance
gift, and the exact value needed for finding #1). **Fix:** endpoint retired
(410); admin-gate.js now asks `/api/admin/check`, verified server-side.

**9. Credits & Founding Member records: IDOR — FIXED**
`/api/credits/me` and `/api/founding-member/me` returned any member's
balances/status for a supplied `guestId`. **Fix:** requester's verified
Clerk uid must match, or admin.

**10. Partner notification prefs publicly writable — FIXED**
`/api/partner-notif` POST keyed by guessable property slug. **Fix:** admin
or verified partner of that property.

**11. Admin unread counters readable — FIXED**
`/api/unread-count?role=admin` leaked counts; now returns zeros unless the
caller is a verified admin (graceful for badge pollers).

## Accepted / informational (no change shipped)

- **CORS is `*` on API responses.** Auth is header-token based (no cookies),
  so cross-origin requests can't ride a victim's session; left open for now.
- **/api/presence and /api/notify-toggle** accept writes keyed by
  conversation id. Conversation ids are long and random (not enumerable);
  worst case is nuisance presence/preference flips. Revisit if partner
  count grows.
- **pp-team privilege model:** a partner can add any Clerk user id to their
  own property's access list. Known and acceptable while partners are
  trusted (documented in HANDOFF v75l); gate behind admin approval before
  onboarding external partners.
- **Partner/customer page shells** render before data auth (UI gate only);
  all data calls are server-enforced. Cosmetic.
- **/api/founding-member/stats, /api/property (GET), /api/journal (GET),
  /api/unread-count guest/partner roles** are public by design (marketing
  counters, published listings, badge counts).

## Verified clean

- **Stripe webhook:** HMAC signature properly verified; unsigned → 400.
- **Clerk webhook:** svix signature verified when secret set.
- **Payments:** deposit paths idempotent; sync-payment requires the
  requester's email to match the booking; amounts come from the offer
  record server-side, never the client.
- **Secrets:** none committed to the repo (checked files + git history);
  all keys live in Cloudflare env vars.
- **XSS:** message/booking renderers escape guest-supplied text
  (`escHtml`/`textContent`) on the hot paths sampled (admin bookings,
  pp-conversations bubbles, Envoy drawer uses DOM text nodes). Not an
  exhaustive line-by-line pass; new render code should keep using the
  same escapers.

## Residual risk / next steps

1. **Add `RESEND_INBOUND_WEBHOOK_SECRET`** (finding 4) — the one open loop.
2. Rotate nothing: no secrets were exposed by the repo itself. But given
   finding #1 was live on the public internet, consider reviewing KV for
   unexpected admin-allowlist entries (admin-settings → allowlist) and
   recent property/journal edits you don't recognize.
3. Before onboarding untrusted partners: per-page partner gate + pp-team
   add-approval flow.
4. Periodic re-run of this audit after major feature builds.
