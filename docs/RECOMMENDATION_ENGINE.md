# Move & Flow Recommendation Engine

Move & Flow uses a deterministic, rule- and score-based recommendation engine implemented in [`src/lib/move/`](../src/lib/move/). Large language models (including Google Gemini) are **never** called to filter, score, or rank physical activities.

---

## 1. Pipeline Overview

```text
App / Companion State
        │
        ▼
buildMoveContext()               [src/lib/move/context-adapter.ts]
        │  Cycle phase/day, normalized symptoms, mood -> energy level, age bracket
        ▼
evaluateContextSafety()          [src/lib/move/safety.ts]
        │  Acute red-flag check -> pauses recommendations cleanly if triggered
        ▼
evaluateActivitySafety()         [src/lib/move/safety.ts]
        │  Per-activity exclusion across the 20-item MOVE_ACTIVITY_CATALOG
        ▼
scoreActivity()                  [src/lib/move/recommender.ts]
        │  Additive weighted score + up to 3 non-clinical matchReasons
        ▼
Deterministic Sort & Slice       [src/lib/move/recommender.ts]
   Score DESC -> FNV-1a(rotationSeed, id) ASC -> id localeCompare ASC -> top 1..5
```

---

## 2. Context Construction

[`buildMoveContext()`](../src/lib/move/context-adapter.ts) translates application state into a normalized `MoveRecommendationContext`:

1. **Cycle state:** Uses `params.isOnPeriod` (forced `"period"` when active) or derives `cycleDayFor` and `kindFor`/`phaseLabel` from `profile` via [`src/lib/cycle.ts`](../src/lib/cycle.ts).
2. **Canonical symptoms:** Normalizes freeform symptom tags via `normalizeSymptom()` ([`src/lib/symptom-catalog.ts`](../src/lib/symptom-catalog.ts)).
3. **Energy derivation (`deriveEnergyLevel`):**
   - Returns `"low"` whenever `"fatigue"` is present or `mood` is `"heavy"`, `"low"`, or `"tender"`.
   - Returns `"radiant"` when `mood` is `"radiant"` or `"blooming"`.
   - Defaults to `"steady"` (`"calm"`, `"reflective"`, or omitted mood).
4. **Age personalization (`deriveAgeGroup`):** Derives non-clinical age brackets (`teens`, `twenties_thirties`, `fourties_fifties`, `sixties_plus`, or `all_ages`) from DOB without acting as a medical classifier or sole determinant.
5. **History & variety inputs:** Accepts account-scoped `recentActivityIds` (top 3 recent completions from `selectRecentCompletedActivityIdsForUser`) and a local-calendar `rotationSeed`.

Companion queries bridge through [`src/lib/move/companion-boundary.ts`](../src/lib/move/companion-boundary.ts) (`getMoveRecommendations`), extracting symptom phrases and duration requests (`5 min`–`120 min`) from user messages while still passing through the same deterministic safety and scoring pipeline.

---

## 3. Hard Safety & Eligibility Gates

Implemented synchronously in [`src/lib/move/safety.ts`](../src/lib/move/safety.ts):

1. **Global Context Pause (`evaluateContextSafety`):** If `symptoms` or `limitations` match acute flags (`chest pain`, `fainting`, `fever`, `acute injury`, `severe pain`, `shortness of breath`), `canRecommend` is `false` and `recommendActivities()` immediately returns `[]` with a supportive rest notice.
2. **Low-Energy & Menstrual Intensity Cap:** When `energyLevel === "low"`, mood is `"low"`/`"heavy"`, `"fatigue"` or `"cramps"` is present, or `cyclePhase` is `"period"`/`"menstrual"`, activities with `intensity === "moderate"` or `"invigorating"` are excluded.
3. **Fitness Level Guard:** Beginners (`fitnessLevel === "beginner"`) cannot receive `"advanced"` difficulty activities.
4. **Equipment Compatibility (`isActivityEquipmentCompatible`):** When `availableEquipment` is explicitly provided (non-empty), all `requiredEquipment` (excluding `"none"`) must be available and at least one `alternativeEquipment` item (or `"none"`) must match. When `availableEquipment` is `undefined`, no equipment penalty or bias is applied.
5. **Contraindications & Caution Symptoms:** Activities listing an active user symptom in `safetyMetadata.contraindications` are excluded. Active `"dizziness"` additionally excludes elevated-leg/inversion postures (`move-legs-up-the-wall` or `contraindications` containing `"dizziness"`), `"strength"` exercises, and any activity with `intensity !== "gentle"`.
6. **Physical Limitations:** `"knee pain"` / `"knee injury"` excludes `move-chair-sit-to-stand` and squat instructions; `"wrist pain"` excludes exercises requiring wrist weight-bearing (`"wrists beneath shoulders"`).

---

## 4. Scoring Weights & Cooldown

Every eligible activity starts from a baseline score of **`50`**, plus the additive weights defined in `WEIGHTS` ([`src/lib/move/recommender.ts`](../src/lib/move/recommender.ts)):

| Factor | Condition | Weight |
| --- | --- | --- |
| Primary symptom match | Per normalized user symptom in `primarySymptomContexts` | `+50` |
| Secondary symptom match | Per symptom in `symptomContexts` (not in primary) | `+30` |
| Menstrual cycle match | `movePhase === "menstrual"` and `"menstrual"` in `cycleContexts` | `+35` |
| Menstrual category bonus | Additional bonus when `category === "period_supportive"` | `+25` |
| Non-menstrual cycle direct | Follicular / ovulation / luteal matches `cycleContexts` | `+25` |
| Cycle fallback (`"any"`) | Phase known & `"any"` in `cycleContexts` (`+5` when phase unknown) | `+15` (`+5`) |
| Low energy / fatigue | Activity intensity `"gentle"` / `"low"` | `+30` / `+15` |
| Radiant / blooming energy | Intensity `"moderate"` or `"invigorating"` | `+35` |
| Radiant beginner-active | Intensity `"low"` in `mobility`, `strength`, or `yoga` | `+25` |
| Steady state pacing | Intensity `"gentle"` or `"low"` | `+10` |
| Fitness level alignment | Matches `userFitness` / Mismatch | `+25` / `-20` |
| Wellness goal alignment | Per matching goal in `context.goals` | `+25` |
| Equipment preference | Explicit no-equipment match / Specific equipment match | `+10` / `+15` |
| Preferred duration | Within ±180s (`3 min`) / Exceeds preference by >300s (`5 min`) | `+20` / `-15` |
| Age bracket match | Matches `ageGroup` or `"all_ages"` | `+10` |
| **Recent activity cooldown** | **Most recent (`rank === 0`) / 2nd–3rd recent (`rank 1..2`)** | **`-15` / `-8`** |

### Cooldown Scoping & Tie-Breaking

- **Recency cooldown:** Uses up to the 3 most recent distinct activity IDs (`recentActivityIds`). On screen, `selectRecentCompletedActivityIdsForUser` scopes history strictly to `session.userId === activeUserId` so cross-user or un-owned legacy sessions do not skew ranking. Because the maximum penalty (`-15`) is smaller than symptom (`+50`/`+30`) and menstrual (`+35`/`+60`) bonuses, variety never overrides clinical-safety or comfort fit.
- **Deterministic tie-breaking:** Equal scores sort using `hashTieBreakerKey(rotationSeed, activity.id)` (unsigned 32-bit FNV-1a hash), falling back to `a.activity.id.localeCompare(b.activity.id)` when no seed is present or hashes match.
- **Output cap:** `recommendActivities()` clamps `limit` between `1` and `5` (default `5`).

---

## 5. Catalogue, Simulation & Limitations

- **Catalogue size:** 20 activities in [`src/lib/move/activity-catalog.ts`](../src/lib/move/activity-catalog.ts), backed by 19 `.mp4` videos and 1 `.png` instructional infographic in `public/move-media/` verified via `src/lib/move/media-storage.ts`.
- **3,600-context simulation finding (recorded v1.0 milestone):** Across a 3,600-context calibration sweep documented in [`roadmap.md`](../roadmap.md), all 20 activities were verified reachable as the #1 recommendation under appropriate simulated combinations of cycle phase, energy/mood, symptoms, goals, fitness level, equipment, and duration. *This evaluates ranking variety and constraint correctness, not clinical outcomes.*
- **Current limitations:**
  1. `MoveScreen` does not yet collect UI controls for `goals`, `availableEquipment`, `preferredDurationSeconds`, or `limitations`; those weights only activate when supplied programmatically or via text extraction in Companion queries.
  2. Legacy local `movement_sessions` rows lacking a `userId` are excluded from strict user-scoped recency cooldown calculations.
