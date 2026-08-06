# TrainMate v2 — Authentication Module Design (Sprint 2A)

Status: DESIGN ONLY — no code, no Prisma schema, no routes, no frontend changes.
Author: Lead Backend Engineer
Reviewers required: Security, Platform, Frontend

> Note on inputs: `docs/Backend-Specification.md`, `docs/Backend-Architecture.md`, and
> `docs/Implementation-Roadmap.md` are not present in this repository. This design is therefore
> grounded in the **observed current system**: Supabase Auth (email/password, auto-confirm on),
> Postgres with owner-scoped RLS, and three user-owned tables (`profiles`, `daily_logs`,
> `journal_entries`), plus the stated Sprint 2A target of a self-hosted Express + Prisma auth
> service. Where a spec value is unknown, the assumption is stated inline and marked **[ASSUMPTION]**
> so it can be confirmed or overridden at review.

---

## 1. Authentication architecture

### 1.1 Chosen model

A **self-hosted, stateless-access / stateful-refresh** authentication service, owned by the
backend monolith, exposed under `/api/v1/auth/*`.

- **Access token**: short-lived JWT, signed asymmetrically (EdDSA/Ed25519), never persisted server-side.
- **Refresh token**: long-lived opaque random string, hashed at rest, one row per session, rotated on every use.
- **Session** is the unit of revocation, not the user.

**Why this model.**
Pure-stateless JWT (access+refresh both JWT, no server state) cannot revoke a stolen token before
expiry — unacceptable for an app holding health/training data. Pure-stateful sessions (DB lookup on
every request) put a database round-trip in the hot path of every authenticated call. The hybrid
gives O(1) request-path verification with a real revocation surface: kill the session row and the
attacker gets at most one access-token lifetime (≤15 min) of residual access.

**Why asymmetric (EdDSA) over HS256.**
Verification requires only the public key, so future services (workers, an edge gateway, a mobile
BFF) can verify without holding a signing secret. It also removes the classic "leaked HMAC secret =
token forgery anywhere" blast radius. Ed25519 over RS256 because signatures and keys are smaller and
verification is faster; JWT `alg` is pinned server-side and the `alg` header from the token is never
trusted (guards against `alg: none` and HS/RS confusion).

**Why a session table over a token denylist.**
A denylist is unbounded and fails open if the store is unavailable. A session allowlist is bounded
by real user devices, is naturally queryable for a "your devices" UI, and fails closed.

### 1.2 Component boundaries

| Component | Responsibility | Why separate |
|---|---|---|
| `AuthController` | HTTP shape, status codes, cookie writes | Keeps transport concerns out of logic; lets us add a gRPC/mobile surface later |
| `AuthService` | Register, login, refresh, logout, verify, reset orchestration | Single place where auth invariants live and get tested |
| `TokenService` | Sign/verify JWT, mint/hash/rotate refresh tokens, key selection | Isolates crypto so key rotation touches one file |
| `PasswordService` | Argon2id hash/verify, rehash-on-login, breach check | Lets us change KDF parameters centrally and safely |
| `MailService` | Verification + reset dispatch via queue | Email must never block or fail the auth request |
| `AuthRepository` | Prisma access for users, sessions, tokens | Enables the Supabase→Prisma migration to be a repository-layer change, not a service rewrite |
| `authenticate` / `authorize` middleware | Request-path enforcement | Enforcement must be one code path, not per-route logic |

**Why the repository split matters specifically for this project.** During migration (§19) the same
`AuthService` will run against both Supabase-issued identities and locally-issued ones. Keeping data
access behind a repository is what makes dual-read possible without forking the business logic.

### 1.3 Key management

- Two active signing keys at all times: `current` (signs) and `next` (verify-only, pre-published).
- Keys identified by `kid` in the JWT header; verifier selects by `kid`, rejects unknown `kid`.
- Public keys published at `GET /.well-known/jwks.json`.
- Rotation cadence: 90 days, plus immediate on suspected compromise. **[ASSUMPTION]**
- Private keys live in the secret manager, never in the repo, never in the database.

**Why publish JWKS even for a monolith.** It makes rotation a deploy-independent operation and means
adding a second verifier later requires zero coordination. The cost is one static endpoint.

---

## 2. Registration flow

### 2.1 Steps

1. `POST /api/v1/auth/register` with `{ email, password, displayName }`.
2. Validate payload (§13). Reject early, before any DB or crypto work.
3. Normalize email: trim, lowercase, NFKC. Store both `email` (normalized, unique) and `emailOriginal`.
4. Check breach corpus for the password (k-anonymity range query). Reject known-breached passwords.
5. Hash password with Argon2id (§14.1).
6. In **one transaction**: create `User` (status `PENDING_VERIFICATION`), create `Profile` shell, create `EmailVerificationToken`.
7. Enqueue verification email. Commit does not depend on mail delivery.
8. Respond `201` with a **generic** body — no indication of whether the email was already registered.
9. Do **not** issue tokens. The user is not logged in yet.

### 2.2 Why these choices

**Why normalize but keep the original.** Unicode-confusable and case-variant emails are a real
account-takeover and duplicate-account vector; normalization gives a single canonical uniqueness key.
Keeping the original preserves the display form the user typed for correspondence.

**Why the transaction includes the profile row.** The current system creates profiles via a Postgres
`AFTER INSERT` trigger on `auth.users`. That trigger disappears when Supabase Auth does. Moving
profile creation into the same transaction as user creation removes an entire class of
"user exists but has no profile" bugs, and it's testable.

**Why no auto-login on register.** The current app auto-confirms email and signs the user in
immediately. That is convenient but it lets an attacker create accounts on addresses they don't
control, and it means a typo'd email produces a permanently unrecoverable account (no reset path).
Sprint 2A moves to verified-before-full-access. See §6.3 for the migration-safe transition and the
degraded-access compromise that preserves the current onboarding feel.

**Why enumeration-resistant responses.** `POST /register` returning "email already in use" is a free
user-directory oracle. Instead: identical `201` and identical timing for both cases; the *email*
differentiates — a new user gets "verify your address", an existing user gets "someone tried to
register with your address; here's a reset link if that was you." The information goes to the
mailbox owner, not the requester.

**Why the breach check at registration and not only at login.** Cheapest point to intervene; the user
is already in a "choose a password" mindset and no session is at risk. Supabase's HIBP check is
currently disabled — this design turns it on by default and makes it mandatory.

### 2.3 Failure modes

| Failure | Behavior | Why |
|---|---|---|
| Mail queue down | User created, email retried by worker | Registration must not fail on a downstream outage |
| Duplicate email | Generic 201, notification mail to owner | No enumeration |
| Breached password | `422` with an explicit, non-shaming message | The user must be able to act on it |
| DB error mid-flow | Full rollback | No half-created identities |

---

## 3. Login flow

### 3.1 Steps

1. `POST /api/v1/auth/login` with `{ email, password }`.
2. Rate-limit gates: per-IP and per-account (§16). Check before password verification.
3. Look up user by normalized email. **If absent, still perform a dummy Argon2id verification** against a fixed hash.
4. Verify password.
5. If `user.lockedUntil > now` → `423`.
6. On failure: increment `failedLoginCount`, apply progressive lockout, respond `401` with a single generic message.
7. On success: reset failure counters; if the stored hash uses outdated Argon2 parameters, transparently rehash and store.
8. Check status: `SUSPENDED`/`DELETED` → `403`. `PENDING_VERIFICATION` → issue tokens with `scope: limited` (§6.3).
9. Create a `Session` row (device metadata, IP hash, UA hash), mint access JWT + refresh token.
10. Set refresh token as `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth` cookie. Return access token in the response body.
11. Write an `AuthEvent` audit record.

### 3.2 Why these choices

**Why the dummy hash on unknown email.** Without it, a missing user returns in ~1 ms and a real user
in ~150 ms — a trivially measurable enumeration oracle. Constant-ish work removes it.

**Why per-account lockout in addition to per-IP.** Credential stuffing rotates IPs; per-IP alone does
nothing against it. Progressive delay rather than hard lockout, because a hard lockout on a known
email is a denial-of-service weapon against a specific user. Chosen curve: no delay for 1–3 failures,
then 1s/2s/4s/8s… capped at 60s, with a 15-minute lock after 10 failures inside 15 minutes.
**[ASSUMPTION — tune against real traffic]**

**Why the refresh token is a cookie and the access token is not.**
- Refresh in `HttpOnly` cookie: XSS cannot read it, and it's the long-lived credential, so it's the one worth protecting hardest.
- Access token in memory (response body, held in JS memory, never `localStorage`): XSS can steal it, but only for ≤15 minutes, and it can't be silently refreshed by the attacker without also having the cookie.
- `SameSite=Strict` + `Path=/api/v1/auth`: the cookie is only ever sent to refresh/logout endpoints, so CSRF against ordinary API routes is structurally impossible — those routes require the `Authorization` header, which a cross-site form cannot set.

This is a deliberate change from the current implementation, where Supabase stores the session in
`localStorage` and a single XSS gives an attacker a self-renewing session indefinitely.

**Why we hash IP and UA rather than store them raw.** We need them for anomaly detection and the
"your devices" list, not for tracking. Hashing (with a rotating server pepper) preserves the
comparison capability while shrinking the PII footprint and the value of a database dump.

---

## 4. JWT strategy

### 4.1 Access token claims

| Claim | Value | Why |
|---|---|---|
| `iss` | `https://api.trainmate.app` | Rejects tokens from other environments |
| `aud` | `trainmate-api` | Rejects tokens minted for a different audience |
| `sub` | User UUID | Stable subject |
| `sid` | Session UUID | Enables per-session revocation and refresh-reuse correlation |
| `jti` | Token UUID | Audit correlation; targeted denylist entry if ever needed |
| `iat`, `nbf`, `exp` | 15-minute lifetime | Bounds stolen-token damage |
| `ver` | Integer, from `user.tokenVersion` | Global per-user invalidation (password change, "sign out everywhere") |
| `scope` | `full` \| `limited` | Encodes unverified-email degraded access |
| `roles` | Array | Coarse authorization |

**Deliberately excluded:** email, display name, any profile or health data.
**Why.** A JWT is base64, not encrypted — anything inside it is public to anyone who sees the token,
including browser devtools and any proxy log that captured an `Authorization` header. Identity data
belongs behind an authenticated `GET /me`, and putting it in the token also makes the token stale the
moment the user edits their profile.

### 4.2 Lifetime: 15 minutes

**Why 15.** The window is the maximum period a revoked or stolen token stays usable. Shorter (5 min)
multiplies refresh traffic ~3× and makes flaky-network UX worse; longer (60 min) makes logout a lie
for a full hour. 15 minutes is the standard trade-off point, and with silent refresh the user never
perceives it.

### 4.3 Verification rules (all mandatory, fail closed)

1. `alg` pinned to `EdDSA` from server config; the token's own `alg` header is never used to pick the algorithm.
2. `kid` must resolve to a known public key.
3. `iss` and `aud` exact match.
4. `exp`/`nbf` with a maximum 30-second clock skew allowance.
5. `ver` must equal the current `user.tokenVersion` (cached, §4.4).
6. `sid` must not be in the revoked-session cache.

**Why `ver` and `sid` are both checked.** They cover different events. `ver` is the nuclear option
(password changed → every device out). `sid` is surgical (one lost phone). Without both, "log out
this device" and "log out everywhere" collapse into the same blunt instrument.

### 4.4 Making revocation cheap

A Redis-backed cache holds `tokenVersion` per user and a set of revoked `sid`s (TTL = access token
lifetime, since after that the token expires anyway).

**Why TTL equals the access lifetime.** A revoked session only needs to be remembered as long as an
outstanding access token could still reference it. This keeps the revocation set permanently small
instead of growing forever.

**Why fail closed on cache unavailability.** If Redis is down we fall back to a Postgres read rather
than skipping the check. Slower, but "auth degrades to slow" is acceptable; "auth degrades to
unrevocable" is not.

---

## 5. Refresh token strategy

### 5.1 Design

- **Opaque** 32-byte CSPRNG value, base64url encoded. Not a JWT.
- Stored **hashed** (SHA-256; the value is already high-entropy so a slow KDF adds nothing).
- **Rotated on every use**: each refresh invalidates the presented token and issues a new one.
- **Reuse detection**: presenting an already-rotated token revokes the entire session family immediately.
- Absolute lifetime 30 days; idle lifetime 14 days. **[ASSUMPTION]**

### 5.2 Why

**Why opaque, not a JWT.** A refresh token is only ever presented to our own auth endpoint, which
always hits the database anyway to rotate it. Statelessness buys nothing, and a JWT refresh token
would leak `sub`/`sid` to anyone who obtained it.

**Why hash at rest.** A database dump then contains no usable long-lived credentials. Same reasoning
as password hashing, minus the need for a slow KDF because the input has 256 bits of entropy — an
attacker cannot brute-force it, so Argon2 here would only cost us latency.

**Why rotation + reuse detection.** This is the single highest-value control in the whole design.
Without rotation, a stolen refresh token grants silent access for 30 days and is undetectable. With
rotation, the legitimate client and the attacker inevitably both present the same token once; that
collision is a *signal*. On detection: revoke the family, bump `tokenVersion`, audit-log, and email
the user. We accept the false-positive cost (a user on a flaky connection can be logged out) because
the alternative is an undetectable long-lived compromise.

**Why a short rotation grace window (10s).** Genuine clients retry, and double-submitted refreshes
from a dropped response would otherwise nuke healthy sessions. Within 10 seconds of rotation, the
previous token returns the *same* newly issued pair instead of triggering reuse detection. Outside
that window, it is treated as theft. This is the pragmatic tuning that makes strict rotation
survivable in production.

### 5.3 Refresh flow

1. `POST /api/v1/auth/refresh`, token read from cookie.
2. Hash and look up. Unknown → `401`.
3. If `revokedAt` set → **reuse detected** → revoke family, bump `tokenVersion`, `401`, alert.
4. If expired / session revoked / user not active → `401`, clear cookie.
5. Mark used, issue new refresh + access, link `replacedById` to preserve the family chain.
6. Set new cookie, return new access token.

**Why keep the chain (`replacedById`).** It converts a reuse event from "something is wrong" into a
forensic trail: which device, when, and how far back the compromise goes.

---

## 6. Email verification flow

### 6.1 Token design

- 32-byte CSPRNG, delivered in the URL, stored **hashed**, single-use, 24-hour expiry.
- One active token per user; issuing a new one invalidates the previous.

**Why hashed.** Verification links land in logs, proxies, mail-scanner systems, and browser history.
A database leak must not yield working links, and a mail-scanner prefetch must not silently verify.

**Why 24 hours.** Long enough for a user who checks mail the next morning, short enough that a
long-dormant leaked mailbox isn't a live account-claim vector.

### 6.2 Flow

1. Register (or `POST /auth/verify-email/resend`) → token issued, email queued.
2. User clicks → frontend `/verify-email?token=…` → `POST /api/v1/auth/verify-email`.
3. Backend hashes, looks up, checks expiry and single-use, sets `emailVerifiedAt`, promotes status to `ACTIVE`, consumes the token.
4. If the user has an active session, their next refresh yields `scope: full`.

**Why the frontend POSTs rather than the link being a GET that mutates state.** Mail clients and
security scanners prefetch GET links. A prefetch that verifies an address defeats the point of
verification. The GET renders a page; the POST performs the state change.

### 6.3 Degraded access for unverified users — migration-critical

Unverified users receive `scope: limited`:

- **Allowed**: read own profile, complete onboarding, verify, resend, logout.
- **Denied**: writes to `daily_logs`, `journal_entries`, profile export, email change.

**Why not a hard block.** Every existing production user was created under auto-confirm and has
`emailVerifiedAt = null`. A hard gate would lock out the entire installed base on deploy day.
Degraded access lets us ship enforcement immediately for new accounts while existing users are
migrated on their next login (§19.4). It also preserves the current "sign up → onboarding →
dashboard" feel that the product deliberately built.

---

## 7. Password reset flow

### 7.1 Request

1. `POST /api/v1/auth/forgot-password` with `{ email }`.
2. Rate-limit: 3/hour per email, 10/hour per IP. **[ASSUMPTION]**
3. **Always** respond `200` with "if an account exists, we've sent a link" — regardless of existence.
4. If the account exists: invalidate outstanding reset tokens, issue a new one (32 bytes, hashed, **1-hour** expiry, single-use), enqueue mail.
5. If it does not: do nothing, but consume equivalent time.

**Why 1 hour, shorter than verification's 24.** A reset token is a full account-takeover primitive;
a verification token only confirms an address the user already claimed. Risk asymmetry → shorter TTL.

**Why the non-enumerating response.** The current app already does this correctly and it must be
preserved — this is the one place where a helpful error message hands over a user directory.

### 7.2 Consume

1. `POST /api/v1/auth/reset-password` with `{ token, newPassword }`.
2. Validate the new password against the full policy including the breach check.
3. Reject if the new password equals the current one (compare via hash verify).
4. Argon2id-hash and store; set `passwordChangedAt`.
5. **Revoke every session, increment `tokenVersion`, invalidate all reset and verification tokens.**
6. Send a "your password was changed" notification email.
7. Do **not** auto-login. Redirect to sign-in.

**Why global session revocation on reset.** The overwhelmingly common reason for a reset is
"I think someone else has access." A reset that leaves the attacker's session alive is
security theater. This is a concrete gap in the current implementation, where
`supabase.auth.updateUser({ password })` is followed by a navigate to the dashboard with other
sessions untouched.

**Why no auto-login.** Proves the user can authenticate with the new credential, and prevents a
reset link forwarded to the wrong person from silently becoming a live session.

**Why verify the recovery session exists before rendering the form.** The current
`/reset-password` route renders unconditionally and fails only at submit. The design requires the
page to validate the token server-side first (`GET /auth/reset-password/validate?token=…`) so an
invalid or expired link says so immediately.

---

## 8. Logout flow

### 8.1 Single-session logout

`POST /api/v1/auth/logout`:
1. Revoke the current `Session` and its refresh token chain.
2. Add `sid` to the revoked-session cache (TTL = access lifetime).
3. Clear the refresh cookie with matching attributes.
4. Audit-log.
5. Return `204` — **idempotent**: logout with no/invalid session also returns `204`.

**Why idempotent.** Logout must never fail. A user clicking "log out" and getting a `401` is the
worst possible outcome: they believe they're still signed in, or worse, believe they're signed out
when they aren't.

### 8.2 Global logout

`POST /api/v1/auth/logout-all`: revoke all sessions + increment `tokenVersion`.

**Why `tokenVersion` here.** Session revocation alone leaves already-issued access tokens valid until
expiry on every device. Bumping the version invalidates them at the next request.

### 8.3 Client obligations (documented contract, not implemented in this sprint)

- Discard the in-memory access token.
- Clear the query cache and any client-side caches of user data.
- Navigate with history **replace**, so Back cannot render a stale authenticated screen.

**Why this is called out in a backend document.** Back-button exposure is a genuine finding in the
current app. The backend cannot fix it alone — the tokens are already dead, but a client-side
rendered cache still paints private data. The contract has to be explicit or it will be missed.

---

## 9. Protected route flow

### 9.1 Per-request sequence

```text
Request
  → extract Bearer token (Authorization header only; never query string)
  → verify signature (pinned alg, kid lookup)
  → validate iss / aud / exp / nbf
  → check tokenVersion (cache → DB fallback)
  → check sid not revoked
  → check scope sufficient for this route
  → check roles/ownership
  → attach req.auth = { userId, sessionId, scope, roles }
  → handler
```

**Why the header only, never a query parameter.** Query strings are written to access logs, proxy
logs, and `Referer` headers.

**Why `req.auth.userId` is the *only* accepted identity source in handlers.** No handler may read a
user id from the body, path, or a client-supplied header. This one rule eliminates the entire IDOR
class. Enforced by lint rule and code review.

### 9.2 Ownership authorization

Every user-owned resource (`profiles`, `daily_logs`, `journal_entries`) is queried with
`where: { userId: req.auth.userId, … }` — ownership is a **query predicate**, not a post-fetch check.

**Why a predicate rather than fetch-then-compare.** Fetch-then-compare has already loaded the other
user's row into memory by the time it decides to refuse, and a single missing `if` becomes a data
breach. As a predicate, forgetting it returns *your own* rows or nothing — it fails safe.

**Why this matters for the Supabase migration.** RLS currently enforces this at the database level
with `auth.uid() = user_id`. Once Prisma connects as an application role, **RLS no longer protects
anything**, because the app role is not the user. The application layer must reproduce every policy
that RLS was providing. Losing sight of this is the single most likely way this migration introduces
a data breach; §19.5 makes it a hard gate.

### 9.3 Response codes

`401` unauthenticated/invalid token · `403` authenticated but not permitted · `404` for a resource
owned by someone else (never `403`, which would confirm existence) · `423` locked · `429` rate-limited.

---

## 10. Database schema (conceptual)

Tables live in the `auth` application schema; existing domain tables are untouched.

### `users`
`id` (uuid, pk) · `email` (citext, unique, normalized) · `emailOriginal` · `passwordHash` ·
`passwordAlgo` · `passwordChangedAt` · `emailVerifiedAt` (null) · `status` (enum) ·
`tokenVersion` (int, default 0) · `failedLoginCount` · `lockedUntil` · `lastLoginAt` ·
`supabaseUserId` (uuid, unique, nullable) · `createdAt` · `updatedAt` · `deletedAt`

- **Why `supabaseUserId`**: every existing row in `profiles`, `daily_logs`, and `journal_entries` is keyed by the Supabase `auth.users.id`. Preserving that id as the new primary key (§19.2) means **zero domain-data rewrites**. The column is retained for provenance and rollback.
- **Why `passwordAlgo`**: makes KDF upgrades a data migration instead of a forced global reset.
- **Why `tokenVersion` on the user**: one integer compare gives global invalidation.
- **Why soft delete**: GDPR erasure and accidental-deletion recovery need different mechanisms; hard delete cascading into a year of health logs is unrecoverable.

### `sessions`
`id` · `userId` (fk, cascade) · `createdAt` · `lastUsedAt` · `expiresAt` · `revokedAt` ·
`revokedReason` (enum) · `ipHash` · `userAgentHash` · `deviceLabel`

- **Why a session table at all**: the revocation surface, and the data source for a future "active devices" screen.
- **Why `revokedReason`**: distinguishing `USER_LOGOUT` from `REUSE_DETECTED` from `PASSWORD_CHANGED` turns the audit log into something an incident responder can actually use.

### `refresh_tokens`
`id` · `sessionId` (fk, cascade) · `tokenHash` (unique, indexed) · `issuedAt` · `expiresAt` ·
`usedAt` · `revokedAt` · `replacedById` (self-fk)

- **Why one row per rotation** rather than mutating in place: the chain is what makes reuse detection and forensics possible.
- **Why unique index on the hash**: it's the lookup key on the hot refresh path.

### `email_verification_tokens` / `password_reset_tokens`
`id` · `userId` · `tokenHash` (unique) · `expiresAt` · `consumedAt` · `createdAt` · `requestIpHash`

- **Why two tables, not one polymorphic table**: different TTLs, different rate limits, different revocation triggers, and different blast radius. Merging them invites applying reset-grade rules to verification and vice versa.

### `auth_events` (append-only)
`id` · `userId` (nullable) · `type` (enum) · `at` · `ipHash` · `userAgentHash` · `metadata` (jsonb)

- **Why append-only and nullable `userId`**: failed logins for nonexistent accounts are exactly the events you need during an attack. Immutability is what makes it evidence.
- Retention 180 days. **[ASSUMPTION]**

### Indexes
`users(email)` unique · `users(supabaseUserId)` unique · `sessions(userId, revokedAt)` ·
`refresh_tokens(tokenHash)` unique · `refresh_tokens(sessionId)` ·
`*_tokens(userId, consumedAt)` · `auth_events(userId, at desc)` · `auth_events(type, at desc)`

---

## 11. Prisma model design (structure only — no schema code)

Design intent to hand to implementation:

- **Models**: `User`, `Session`, `RefreshToken`, `EmailVerificationToken`, `PasswordResetToken`, `AuthEvent`.
- **Enums**: `UserStatus` (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DELETED`), `RevokeReason`, `AuthEventType`, `PasswordAlgo`.
- **Relations**: `User 1—n Session`, `Session 1—n RefreshToken`, `RefreshToken 0..1—0..1 RefreshToken` (self, `replacedById`), `User 1—n` each token table, `User 1—n AuthEvent`.
- **Cascade policy**: `User → Session → RefreshToken` cascade on delete; `AuthEvent` uses `SetNull` so history survives erasure.
- **Ids**: application-generated UUIDv7 rather than database defaults.
- **Timestamps**: `timestamptz`, UTC only.
- **Field-level rule**: `passwordHash` and every `tokenHash` are excluded from all default selects; repositories opt in explicitly.

**Why UUIDv7 generated in the app.** Time-ordered, so it indexes like a sequential key without the
enumerability of an integer, and generating it in the app means the id is known before the insert —
which the register transaction needs.

**Why `timestamptz` everywhere.** Every expiry decision in this module is a time comparison. A single
naive timestamp column is a security bug waiting for a DST boundary.

**Why exclude secrets from default selects.** Prisma's default is to return every scalar. One
`findUnique` on a serialized response and the password hash is in a log. Opt-in makes leaking
deliberate rather than accidental.

---

## 12. API endpoints

Base: `/api/v1/auth`. All responses use a single error envelope `{ error: { code, message } }` with
stable machine-readable codes.

| Method | Path | Auth | Success | Purpose |
|---|---|---|---|---|
| POST | `/register` | none | 201 | Create account, send verification |
| POST | `/login` | none | 200 | Issue access + refresh |
| POST | `/refresh` | cookie | 200 | Rotate refresh, new access |
| POST | `/logout` | access | 204 | Revoke current session |
| POST | `/logout-all` | access | 204 | Revoke all sessions |
| POST | `/verify-email` | none | 200 | Consume verification token |
| POST | `/verify-email/resend` | access(limited) | 202 | Reissue verification |
| POST | `/forgot-password` | none | 200 | Always generic |
| GET | `/reset-password/validate` | none | 200/410 | Pre-flight link check |
| POST | `/reset-password` | none | 200 | Consume reset token |
| POST | `/change-password` | access(full) | 200 | Requires current password |
| GET | `/me` | access | 200 | Identity + profile summary |
| GET | `/sessions` | access(full) | 200 | Active devices |
| DELETE | `/sessions/:id` | access(full) | 204 | Revoke one device |
| GET | `/.well-known/jwks.json` | none | 200 | Public keys |

**Why `/change-password` requires the current password even with a valid session.** Re-authentication
for a privilege-changing operation. Otherwise a 15-minute stolen access token converts into permanent
account ownership. Same rule will apply to email change and account deletion.

**Why `202` on resend.** Accurate: mail is queued, not delivered.

**Why versioned from day one.** The frontend and the backend will not deploy atomically during the
Supabase migration; `v1` is what lets both run simultaneously.

---

## 13. Validation rules

Schema validation at the edge (Zod), executed before any DB or crypto work. Unknown fields rejected,
not stripped.

**Email**: required · trim · lowercase · NFKC · RFC-5322 shape · ≤254 chars · disposable-domain
denylist (warn-only initially).
**Password**: 12–128 chars · not in breach corpus · not similar to email or display name · no
composition rules (no forced symbol/digit/uppercase).
**Display name**: 1–60 chars after trim · no control characters · Unicode allowed.
**Tokens**: exact expected length, base64url charset, rejected on shape before any lookup.

**Why 12 characters and no composition rules.** NIST SP 800-63B: length and breach-screening measurably
reduce compromise; composition rules measurably reduce entropy by pushing users to `Password1!`.
This raises the current 8-character minimum.

**Why 128 max.** Argon2id over an unbounded input is a trivial CPU-exhaustion DoS.

**Why reject unknown fields rather than strip them.** A client sending `{ email, password, role: "admin" }`
is a signal worth surfacing loudly, not silently discarding.

**Why validate token *shape* before lookup.** Avoids a database round-trip per garbage request during
a token-brute-force attempt.

---

## 14. Security considerations

### 14.1 Password storage
Argon2id · memory 64 MiB · iterations 3 · parallelism 1 · 16-byte salt · 32-byte output.
**[ASSUMPTION — calibrate to ~250 ms on production hardware]**

**Why Argon2id over bcrypt.** Memory-hardness is what defeats GPU and ASIC cracking; bcrypt's 4 KiB
working set does not. Argon2**id** specifically because it blends 2i's side-channel resistance with
2d's GPU resistance. Parameters and algorithm are stored per-row so they can be raised without a
reset.

### 14.2 Transport and cookies
HTTPS only · HSTS with preload · refresh cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`
· `__Host-` prefix.

**Why `__Host-`.** Binds the cookie to the exact origin with no `Domain` attribute, so a compromised
sibling subdomain cannot set or overwrite it.

### 14.3 Application hardening
- Helmet: CSP without `unsafe-inline`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- CORS: explicit origin allowlist, `credentials: true`, never `*`.
- Body size limit 100 KB on auth routes.
- `timingSafeEqual` for every secret comparison.
- Structured logging with an automatic redaction list: `password`, `token`, `authorization`, `cookie`, `set-cookie`.

**Why CSP is in an auth document.** The access token lives in JS memory. XSS is therefore the primary
threat to it, and CSP is the primary mitigation.

**Why redaction is a hard requirement.** Logs are the most commonly over-shared datastore in any
system. A reset token in a log line is an account takeover with a paper trail.

### 14.4 Explicit non-goals for Sprint 2A
MFA/TOTP, social login, WebAuthn, device fingerprinting, anomaly-based step-up.
**Why deferred.** Each needs its own recovery-flow design (an MFA implementation without a tested
recovery path locks out real users). Sprint 2A ships correct primitives; these build on them.
The schema reserves room so adding them is additive.

---

## 15. Threat model (STRIDE-informed)

| # | Threat | Vector | Mitigation | Residual risk |
|---|---|---|---|---|
| T1 | Credential stuffing | Breached password reuse | Breach screening, per-account + per-IP limits, progressive lockout | Low-and-slow distributed attempts |
| T2 | Brute force | Password guessing | Argon2id cost + lockout + rate limit | Negligible |
| T3 | Token theft via XSS | Injected script reads memory | CSP, refresh in `HttpOnly` cookie, 15-min access TTL | ≤15 min of access; refresh not stealable |
| T4 | Token theft via network | MITM | TLS + HSTS preload | Negligible |
| T5 | Refresh replay | Stolen refresh token | Rotation + reuse detection + family revocation | One window until legitimate client refreshes |
| T6 | CSRF | Cross-site request | `SameSite=Strict`, scoped cookie path, header-based auth on API routes | Negligible |
| T7 | User enumeration | Differential responses/timing | Generic responses, dummy hashing, uniform timing | Side channels via mail delivery latency |
| T8 | Reset-link interception | Compromised mailbox | 1h TTL, single-use, hashed at rest, change notification | Mailbox compromise is out of scope |
| T9 | Verification prefetch | Scanner opens GET link | State change requires POST | None |
| T10 | Privilege escalation | Client-supplied user id | Identity only from `req.auth` | Requires a review-caught mistake |
| T11 | IDOR | Guessed resource id | Ownership as query predicate; `404` not `403` | Requires a review-caught mistake |
| T12 | JWT forgery | `alg: none`, HS/RS confusion | Server-pinned alg, `kid` allowlist | Negligible |
| T13 | Signing-key compromise | Secret store breach | Asymmetric keys, 90-day rotation, JWKS | Full impersonation until rotation — **highest-severity node** |
| T14 | DB dump | Backup/infra breach | Argon2id passwords, all tokens hashed, IP/UA hashed | Offline cracking of weak passwords |
| T15 | DoS via auth cost | Flood of Argon2 requests | Rate limit *before* hashing, 128-char cap, body limits | Layer-7 volumetric needs edge WAF |
| T16 | Mass account lockout | Attacker locks known emails | Progressive delay, not hard lock; lockout is per (account, IP-class) | Targeted degradation |
| T17 | **RLS coverage gap during migration** | Prisma app role bypasses RLS | Ownership predicates + automated cross-tenant tests as a release gate | **Highest-likelihood breach path this sprint** |

**Why T13 and T17 are called out.** Everything else is bounded. T13 is the only single point that
yields total impersonation, and T17 is the only *new* risk this migration introduces — the current
system's safety net (`auth.uid() = user_id` enforced by Postgres) is removed as a side effect of
switching to Prisma, and nothing in the code will fail loudly when it disappears.

---

## 16. Rate limiting strategy

Redis-backed sliding window, applied **before** password hashing and before DB lookups.

| Endpoint | Per IP | Per account/email | Why |
|---|---|---|---|
| `/login` | 20 / 15 min | 10 / 15 min | Blocks stuffing without blocking an office NAT |
| `/register` | 5 / hour | — | Limits bulk account creation |
| `/refresh` | 60 / 15 min | 60 / 15 min per session | Generous; legitimate clients refresh ~4×/hour |
| `/forgot-password` | 10 / hour | 3 / hour | Prevents mailbox flooding as harassment |
| `/verify-email/resend` | 10 / hour | 3 / hour | Same |
| `/reset-password` | 10 / hour | 5 / hour | Limits token guessing |
| Global authenticated | 300 / min | — | Backstop |

**[ASSUMPTION — all values to be tuned against real traffic]**

**Why keyed on both IP and account.** IP-only fails against distributed stuffing; account-only fails
against spray attacks across many accounts from one host. Both together cover the realistic cases.

**Why Redis and not in-memory.** In-memory counters reset on deploy and are per-instance, so an
attacker just retries until they hit a fresh pod. Any limiter that resets on deploy is decorative.

**Why the limiter runs before hashing.** Argon2id at 64 MiB is the most expensive operation in the
service. Rate limiting *after* it means the attacker still pays nothing and we pay everything.

**Response**: `429` with `Retry-After`. **Why an honest `Retry-After`.** Legitimate clients back off
correctly; attackers learn nothing they couldn't determine by probing.

**Fail mode**: if Redis is unavailable, degrade to a conservative in-memory limiter and alert.
**Why not fail open.** An attacker who can knock over Redis should not thereby remove all rate limiting.

---

## 17. Middleware sequence

```text
1.  requestId                 correlate logs across the request
2.  structuredLogger          with redaction active from the first line
3.  helmet                    security headers before anything can respond
4.  cors                      reject disallowed origins before body parsing
5.  bodyParser (100 KB)       bounded input
6.  cookieParser              refresh routes only
7.  rateLimiter               BEFORE any expensive work
8.  validate (Zod)            reject malformed input before DB/crypto
9.  authenticate              verify JWT, tokenVersion, sid
10. requireScope              full vs limited
11. authorize                 roles / ownership
12. handler
13. auditLogger               record outcome
14. errorHandler              single exit point, sanitized
```

**Why this exact order.** Each layer must be cheaper than the one after it, and each must be able to
reject before the next incurs cost. Two orderings are non-negotiable: **rate limiting before
validation and hashing** (§16), and **validation before authentication** (never run crypto on
malformed input).

**Why a single terminal error handler.** Multiple error paths inevitably diverge, and the divergence
is what leaks stack traces, ORM messages, and enumeration signals. One exit point maps internal
errors to a fixed set of safe codes; details go to logs with the request id, never to the client.

**Why the audit logger sits after the handler.** It records the *outcome*, not the attempt.

---

## 18. Testing strategy

### Unit
Token signing/verification (including tampered `alg`, wrong `kid`, expired, wrong `aud`); Argon2
hash/verify and rehash-on-parameter-change; every validation schema at its boundaries; refresh
rotation and reuse detection state machine; lockout curve.

### Integration (real Postgres + Redis, ephemeral)
Full register → verify → login → refresh → logout cycle; reset invalidates all sessions; reuse
detection revokes the family; rate limiters actually trigger; transaction rollback leaves no partial
user.

### Security tests — release gates, failing build on regression
1. **Cross-tenant access**: user A attempts every endpoint against user B's `profiles`, `daily_logs`, `journal_entries` ids. Must return `404`. *Directly covers T17 — this is the test that replaces RLS.*
2. **Enumeration**: register/login/forgot responses and timings are statistically indistinguishable between existing and nonexistent accounts.
3. **Token abuse**: `alg: none`, HS-signed with the public key, swapped `kid`, expired, wrong issuer/audience, replayed refresh.
4. **Revocation timing**: after logout, the access token stops working within its stated TTL and refresh fails immediately.
5. **Secret leakage**: no test-run log line matches password/token/cookie patterns.

### Load
Login at 100 rps sustained (validates Argon2 parameters against real CPU); refresh at 500 rps.

**Why cross-tenant tests are a release gate rather than a suite.** The migration removes a
database-enforced guarantee. A test that can be skipped is not a replacement for a constraint the
database used to enforce unconditionally.

**Why the "no secrets in logs" test is automated.** It's the failure mode that is never caught by
review and is always caught in an incident.

**Coverage target**: 90% on the auth module; 100% on `TokenService` and `PasswordService`.

---

## 19. Migration from Supabase Auth

### 19.1 Constraint
`profiles`, `daily_logs`, and `journal_entries` all carry a `user_id` FK to `auth.users(id)`, and all
RLS policies are written against `auth.uid()`. The migration must not touch domain data.

### 19.2 Identity preservation
The new `users.id` **is** the existing Supabase user id. **Why:** every domain FK keeps pointing at
the same value, so there is no data rewrite, no downtime window, and rollback stays trivial.
Alternative (new ids + mapping table) was rejected — it means updating every row in three tables and
maintaining a translation layer indefinitely.

### 19.3 Credential migration
Supabase stores bcrypt hashes in `auth.users.encrypted_password`. Import them as-is with
`passwordAlgo = BCRYPT`. On the user's next successful login, verify with bcrypt and transparently
re-hash to Argon2id.

**Why lazy rehash rather than a forced reset.** Bcrypt hashes cannot be converted offline — the
plaintext only exists momentarily at login. A forced password reset for the entire user base is a
support and churn event, and it trains users to click reset links in unexpected emails.
Lazy migration is invisible and completes naturally; a deadline-based forced reset covers the tail
of dormant accounts.

### 19.4 Verification status
Existing users have `email_confirmed_at` set by auto-confirm — that is not proof of ownership. They
are imported as `ACTIVE` with `emailVerifiedAt` carried over but flagged `verificationProvenance = AUTO_CONFIRMED`.

**Why not force re-verification on day one.** It would mass-degrade the entire installed base
simultaneously. Instead they are prompted (non-blocking) to confirm, and the flag lets us tighten
policy later on an informed basis.

### 19.5 Phased cutover

| Phase | Action | Exit criterion |
|---|---|---|
| 0 | Build auth schema; dual-write nothing | Schema deployed, tests green |
| 1 | Shadow import of users; Supabase remains authoritative | Row counts and ids reconcile exactly |
| 2 | New service verifies Supabase JWTs **and** issues its own | Both token types accepted; **cross-tenant test suite green** |
| 3 | Frontend switches to new endpoints; Supabase Auth read-only | Error rates flat for 72h |
| 4 | Supabase Auth disabled; RLS policies rewritten or the DB role locked down | Zero Supabase auth calls for 7 days |

**Why Phase 2 dual-verification.** Frontend and backend do not deploy atomically. Without an overlap
window, every user with a live session is signed out at the exact moment of cutover.

**Why Phase 4 explicitly addresses RLS.** Once Prisma connects as an application role, `auth.uid()`
returns null and every existing policy silently stops protecting anything. That step must be a
deliberate, verified action — not a side effect noticed later.

**Why the cross-tenant suite gates Phase 2 specifically.** That is the exact moment the application
becomes the sole enforcer of ownership. Before it, the database is still the backstop; after it,
nothing is.

---

## 20. Rollback strategy

### 20.1 Principles
Every phase reverses independently; no phase destroys the previous phase's data until the next is
proven; **[ASSUMPTION]** rollback decisions are on-call authority, not committee.

### 20.2 Per-phase

| Phase | Rollback | Data loss | Time |
|---|---|---|---|
| 1 (shadow import) | Truncate auth schema | None — Supabase authoritative | < 5 min |
| 2 (dual issue) | Feature-flag off new issuance; Supabase JWTs still accepted | New sessions since cutover | < 5 min |
| 3 (frontend switch) | Revert frontend deploy; backend keeps accepting both | None | < 15 min |
| 4 (Supabase off) | Re-enable Supabase Auth; **passwords rehashed to Argon2 are no longer bcrypt-verifiable** | Affected users must reset | < 1 hour |

**Why Phase 4 is the point of no return.** Lazy rehash is destructive to the bcrypt hash. Mitigation:
retain the original bcrypt hash in a write-once `legacyPasswordHash` column for 90 days after Phase 4.
Cost: one nullable column and a scheduled purge. Benefit: the only irreversible step becomes
reversible for a quarter. That trade is obviously correct.

### 20.3 Triggers
Auth error rate > 2% for 5 min · login success rate drops > 10 points from baseline · any confirmed
cross-tenant data access · refresh-reuse false positives > 0.5% of refreshes · p99 login latency > 2s.
**[ASSUMPTION — confirm against the SLOs in the missing spec documents]**

### 20.4 Feature flags
`auth.useLocalIssuer` · `auth.acceptSupabaseTokens` · `auth.enforceEmailVerification` ·
`auth.enforceBreachCheck` · `auth.strictRefreshRotation`.

**Why flags rather than deploy-to-revert.** A revert deploy takes minutes and pulls in unrelated
changes. A flag flip is seconds and surgical. Auth incidents are measured in seconds of user impact.

---

## Open questions for approval

1. Do the three missing spec documents exist elsewhere? Several values marked **[ASSUMPTION]** should be reconciled against them before implementation.
2. Confirm token lifetimes: access 15 min, refresh 30d absolute / 14d idle.
3. Confirm the §6.3 degraded-access model for unverified users — it changes current onboarding behavior for new accounts.
4. Confirm MFA is out of scope for Sprint 2A but that schema headroom is reserved.
5. Confirm email transport (current Lovable managed email, or a dedicated provider).
6. Confirm the Phase 4 `legacyPasswordHash` retention window (proposed 90 days) with legal/privacy.

---

**Design complete. Awaiting approval before any implementation.**
