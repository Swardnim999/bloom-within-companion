# Bloom Within — Production Readiness Audit (read-only)

Method: full source review of all 16 routes and 12 data modules, an automated pass over every screen at 390x844 (signed in and signed out), and a backend security lint. No files were changed.

## 🔴 Critical

**1. No authentication gate on any screen — Auth / Navigation**
`/dashboard`, `/me`, `/cycle`, `/journal`, `/profile`, `/settings`, `/moments-kept`, `/symptoms` all render fully while signed out (verified in a clean browser with no session). There is no `_authenticated` layout and no `beforeLoad` guard anywhere.
Why it matters: private health data screens are reachable by URL; any leftover local cache from a previous user on a shared device is displayed; the app looks "working" while nothing saves.
Fix: move the private routes under a `_authenticated/` layout with the managed sign-in redirect, keep `/`, `/welcome`, `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password` public.

**2. Writes silently no-op when signed out or when the network fails — Journal / Check-in / Profile**
Every store returns early when `getUserId()` is null (`daily-log-store`, `journal-store`, `profile-store`), and no error is surfaced. `journal.tsx handleSave` does `if (!created) return;` — the user taps Save and nothing happens, no toast. Profile `onSave` shows a success state and navigates away regardless of whether the upsert succeeded.
Why it matters: silent data loss and false "saved" confirmations on a health journal.
Fix: return an error from the store calls, surface a toast, and keep the composer content on failure.

**3. Cloud hydration overwrites local logs wholesale — Data sync**
`hydrateDailyLogsFromCloud()` rebuilds the five localStorage maps from scratch and `setItem`s them, running on every mount and on `INITIAL_SESSION`/`SIGNED_IN`. Anything logged before the session resolves, offline, or still in flight is erased with no merge or conflict resolution.
Why it matters: a check-in can disappear on refresh; the race is timing-dependent so it will be intermittent in production.
Fix: merge by `log_date` with last-write-wins on `updated_at`, and flush a pending-write queue before overwriting.

**4. Google and Apple sign-in buttons are dead — Auth**
`SocialButtons` in `src/components/auth-shell.tsx` renders two buttons with no handler; they appear on both sign-in and sign-up.
Why it matters: a primary sign-up path that does nothing is read as a broken app.
Fix: wire Google (and Apple) through the platform OAuth helper and enable the providers, or remove the buttons and the "or continue with" divider.

## 🟠 High

**5. Hydration mismatch errors on 5 screens — Dashboard, Cycle, Journal, Me, Moments Kept**
Each throws `Hydration failed because the server rendered text didn't match the client` on load (captured in the browser pass). Cause: date and localStorage-derived values rendered during SSR.
Why it matters: React discards and re-renders the tree — content flash, lost focus/scroll, noisy production errors.
Fix: gate localStorage/date-dependent text behind a hydration flag (the pattern already used for the Me name) or `ssr: false` on these routes.

**6. Hardcoded placeholder reflections on the Me screen — Me**
`src/routes/me.tsx` lines 60-66: "You've been choosing softness lately.", "Your calm moments increased this week.", "You've shown up for yourself beautifully." are rendered verbatim in the "A gentle reflection" card for every user, including a brand-new account.
Why it matters: fabricated insight in a wellness product; contradicts the real Emotional Patterns work.
Fix: derive from the existing insight engines or show the "keep checking in" empty state.

**7. Settings toggles do not persist and do nothing — Settings**
Comfort mode, reminders, calming sounds, reduced motion, biometrics, private mode, affirmation frequency, reminder time are all `useState` in the component; they reset on navigation and are wired to no behaviour. Export/download is also inert.
Why it matters: eight controls that visibly forget the user's choice.
Fix: persist to the profile row and either implement the behaviour or hide the unimplemented rows.

**8. Log-out does not clear the query cache or replace history — Settings**
`onLogOut` signs out, clears local caches, then `navigate({ to: "/welcome" })` without `replace: true` and without cancelling/clearing React Query.
Why it matters: Back returns to a protected shell rendered from stale data.
Fix: cancel + clear queries, then navigate with `replace: true`.

**9. Cycle predictions silently fall back to defaults — Cycle / Dashboard**
`derive()` defaults to a 28-day cycle and 5-day period, and `parseCycleLength` falls back to 28 for any unparsed value. With no `lastPeriod`, `daysToNextPeriod` is 0 while the UI still shows cycle-day framing (signed-out `/cycle` shows "DAY 1 of 28" with "Next period in 27 days").
Why it matters: users can't tell a real prediction from a placeholder one.
Fix: show an explicit "add your last period to see predictions" state whenever `lastPeriod` is absent.

**10. Unbounded and unpaginated reads — Data**
`daily_logs` is selected with no date filter; `journal_entries` is capped at 200 with no pagination, and Moments Kept renders only what that cap returned.
Why it matters: after a year of use the payload grows steadily and older journal entries silently vanish from history.
Fix: window `daily_logs` to the analytics lookback (120-150 days) and paginate Moments Kept.

**11. Leaked-password protection disabled — Auth (backend lint)**
The backend security lint reports HIBP checks off, and sign-up only enforces an 8-character minimum client-side.
Fix: enable leaked-password protection in auth settings.

## 🟡 Medium

**12. Two competing onboarding flows — Onboarding.** `/` is a 5-step marketing carousel that writes `bloom-onboarded` (a flag nothing else reads) and `/onboarding` is the real profile intake. `/` never checks for an existing session, so a signed-in user landing on the root sees the intro again.

**13. Analytics read localStorage only — Analytics.** Emotional Patterns, Restful Days, Hydration and Self-care all `JSON.parse(localStorage...)` instead of querying the database, so their correctness depends entirely on the fragile hydration in issue 3, and they render an empty state during first paint.

**14. Period-length still uses legacy buckets — Profile / Onboarding.** Cycle length was moved to a 21-45 day picker but period length remains "2-3 / 4-5 / 6-7 / 8+ days", parsed back into a single number. Inconsistent within the same form.

**15. No loading states on data screens.** Journal, Me and Moments Kept flip from an empty state to content once hydration lands; there are no skeletons.

**16. No error states for failed reads.** Every store swallows errors into `console.error` and returns empty; a failed fetch is indistinguishable from "no data yet".

**17. Random affirmation index on the Journal.** `Math.random()` in a `useState` initializer contributes to the SSR/client mismatch on that route.

**18. Copy inconsistency.** "Bloom" vs "Bloom Within" alternates across titles, root metadata and headings; root `og:image` points at an old preview deployment URL.

**19. Reset-password route does not verify the recovery link.** It renders the form without checking for a recovery session, so an opened-directly `/reset-password` looks functional and then fails on submit.

## 🟢 Low

**20. Accessibility.** Icon buttons on the header rows have labels, but habit/phase cards are unlabelled `button`s with decorative gradients only; the bottom nav items have no `aria-current`; modals are motion `div`s without dialog roles or focus trapping; several 10-11px muted captions fall below comfortable contrast.

**21. Analytics recompute on every custom event** — seven listeners each re-scan 120 days on any change; fine now, worth memoising later.

**22. No offline/queued-write handling** beyond the localStorage cache.

## Passed

- Routing and 404: every route resolves; the root `notFoundComponent` and `errorComponent` render correctly for unknown paths.
- Mobile responsiveness: no horizontal overflow on any of the 13 screens at 390px; layouts are max-width constrained and thumb-reachable.
- Per-route SEO metadata: unique title and description on all 16 routes.
- Email sign-up, sign-in, forgot-password and log-out call the correct auth APIs with error toasts and loading labels.
- Forgot-password copy is correctly non-enumerating ("if an account exists").
- Row-level security: all three tables have owner-scoped policies on `auth.uid()` for select/insert/update/delete; no anon exposure.
- Cycle engine is genuinely single-source (`src/lib/cycle.ts`) and used by every screen; phase maths, wrap-around and fertile window are correct.
- Journal create/delete round-trips to the database with optimistic local update.
- Symptom catalogue is shared, with the Emotional category correctly de-duplicated against moods; legacy values still categorise.
- Emotional Patterns, Restful Days, Hydration and Self-care Timeline are all computed from real logged data with honest empty states.
- Theme toggle persists and the anti-flash init script works.
- Profile edits propagate app-wide through the profile event.

## 1. Production Readiness Score: 58/100

Feature depth and visual craft are strong; the gaps are in the trust layer — access control, save confirmation, and sync integrity.

## 2. Remaining estimated work

Roughly 5-8 focused working days: 2-3 days for auth gating, save-failure feedback and sync merge; 1-2 days for hydration mismatches and placeholder removal; 1 day for settings persistence; 1-2 days for loading/error states and accessibility.

## 3. Top 10 before deployment

1. Gate all private routes behind authentication (issue 1)
2. Surface save failures instead of silent no-ops (issue 2)
3. Merge instead of overwrite on cloud hydration (issue 3)
4. Wire or remove Google/Apple sign-in (issue 4)
5. Fix the five hydration mismatch errors (issue 5)
6. Remove the hardcoded "gentle reflection" placeholders (issue 6)
7. Persist or hide the inert Settings toggles (issue 7)
8. Harden log-out: clear cache, replace history (issue 8)
9. Explicit "no last period yet" state instead of silent 28-day defaults (issue 9)
10. Enable leaked-password protection and bound the unpaginated reads (issues 10, 11)
