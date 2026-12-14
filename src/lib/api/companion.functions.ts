import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  buildCompanionContext,
  normalizeDateKeyToISO,
  resolveCompanionReferenceDate,
  type CompanionContext,
} from "@/lib/companion/context";
import {
  mergeDailyRecords,
  mergeMovementSessions,
  mergeNourishContext,
  deriveTodayMovement,
  deriveHistoricalContext,
  type DailyRecordInput,
  type MergedMovementSession,
  type ServerNourishPreferences,
  type ServerNourishPlan,
} from "@/lib/companion/historical-context";
import { analyzeRelevance } from "@/lib/companion/context-relevance";
import { getCompanionProvider } from "@/lib/companion/provider";
import { sanitizeWriteSuccessClaims } from "@/lib/companion/persona";
import {
  activeConversationContextSchema,
  validateActiveConversationContext,
  advanceActiveContextTurns,
  updateActiveTopic,
  createActiveContextFromActionResult,
  isContextActive,
  type ActiveConversationContext,
  type ActiveConversationTopic,
} from "@/lib/companion/conversation-context";
import {
  type CompanionActionProposal,
  type CompanionActionResult,
  type CompanionReadAction,
  type CompanionWriteAction,
  COMPANION_READ_ACTIONS,
  COMPANION_WRITE_ACTIONS,
  companionActionProposalSchema,
  validateCompanionActionProposal,
} from "@/lib/companion/actions";
import {
  executeCompanionReadAction,
  formatReadActionResponse,
  resolveCuratedMoveRecommendations,
  type MoveRecommendationsReadData,
} from "@/lib/companion/read-action-executor";
import { matchReadActionIntent } from "@/lib/companion/read-actions";
import {
  type NourishHandoff,
  evaluateNourishSwapIntent,
  extractMealType,
} from "@/lib/companion/nourish-handoff";
import type { RecommendedActivitySummary } from "@/lib/move";
import { fromDateOnly, type Profile } from "@/lib/profile-store";
import {
  emitTelemetry,
  bucketCompanionLatency,
  classifyGeminiFailure,
  generateRequestId,
} from "@/lib/telemetry";

/* ─── Validation Schemas ──────────────────────────────────────────────── */

export const companionMessageRoleSchema = z.enum(["user", "companion"]);

export const companionHistoryItemSchema = z.object({
  role: companionMessageRoleSchema,
  content: z.string().trim().min(1).max(1500),
});

export const companionInputSchema = z.object({
  requestId: z.string().optional(),
  message: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(1500, "Message exceeds 1500 characters"),
  history: z
    .array(companionHistoryItemSchema)
    .max(15, "History exceeds limit of 15 messages")
    .default([]),
  activeContext: activeConversationContextSchema,
  actionProposal: companionActionProposalSchema.optional().nullable(),
  /**
   * Client-supplied daily log snapshot for today's check-in.
   *
   * Architectural Precedence:
   * 1. Authenticated server identity
   * 2. Server-fetched Supabase daily_logs (authoritative historical truth)
   * 3. Client-provided current/today context ONLY when needed to bridge an unsynced local check-in
   * 4. Arbitrary client history is never accepted or allowed to override server history
   */
  clientCheckIn: z
    .object({
      clientDate: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be in canonical YYYY-MM-DD format")
        .refine((val) => normalizeDateKeyToISO(val) === val, "Must be a valid calendar date")
        .optional()
        .nullable(),
      todayMood: z.string().nullable().optional(),
      todaySymptoms: z.array(z.string()).optional(),
      todayWaterGlasses: z.number().optional(),
      hydrationStreak: z.number().optional(),
      hydrationWeeklyAverage: z.number().nullable().optional(),
      isRestfulDay: z.boolean().optional(),
      restfulDaysCountPastMonth: z.number().optional(),
      onPeriod: z.boolean().optional(),
      todayMovement: z
        .object({
          completedCount: z.number().int().min(0).max(50),
          totalDurationMinutes: z.number().int().min(0).max(600),
          sessions: z
            .array(
              z.object({
                activityId: z.string().trim().min(1).max(100),
                activityName: z.string().trim().min(1).max(150),
                category: z.string().trim().max(50).optional(),
                durationMinutes: z.number().int().min(1).max(180),
                completedAt: z.number().int().positive(),
              }),
            )
            .max(3),
        })
        .nullable()
        .optional(),
      movementHistory: z
        .union([z.record(z.unknown()), z.array(z.unknown())])
        .nullable()
        .optional(),
    })
    .optional(),
  /**
   * Bounded Nourish context for today's meal plan and high-level preferences.
   * Strictly excludes: allergies, avoided foods, liked foods, meal IDs, ingredients, detailed macros, swap records.
   */
  clientNourish: z
    .object({
      preferencesConfigured: z.boolean(),
      dietaryPreference: z.string().nullable().optional(),
      cuisines: z.array(z.string()).optional(),
      cookingTime: z.string().nullable().optional(),
      wellnessGoal: z.string().nullable().optional(),
      todayPlan: z
        .object({
          isPartiallyPopulated: z.boolean(),
          populatedCount: z.number().int().min(0).max(4),
          breakfast: z
            .object({
              name: z.string().trim().max(100),
              calories: z.number().int().nonnegative().optional(),
              proteinGrams: z.number().int().nonnegative().optional(),
            })
            .nullable()
            .optional(),
          lunch: z
            .object({
              name: z.string().trim().max(100),
              calories: z.number().int().nonnegative().optional(),
              proteinGrams: z.number().int().nonnegative().optional(),
            })
            .nullable()
            .optional(),
          snack: z
            .object({
              name: z.string().trim().max(100),
              calories: z.number().int().nonnegative().optional(),
              proteinGrams: z.number().int().nonnegative().optional(),
            })
            .nullable()
            .optional(),
          dinner: z
            .object({
              name: z.string().trim().max(100),
              calories: z.number().int().nonnegative().optional(),
              proteinGrams: z.number().int().nonnegative().optional(),
            })
            .nullable()
            .optional(),
        })
        .nullable()
        .optional(),
      swapCountToday: z.number().int().nonnegative().optional(),
    })
    .nullable()
    .optional(),
});

export type CompanionInput = z.infer<typeof companionInputSchema>;

export type CompanionResponse = {
  reply: string;
  ok: boolean;
  activeContext?: ActiveConversationContext | null;
  nourishHandoff?: NourishHandoff | null;
  moveRecommendations?: RecommendedActivitySummary[] | null;
  requestId?: string;
};

export const SAFE_FALLBACK_REPLY =
  "I'm having a quiet moment and couldn't respond just now. Please try again in a little while. 🌸";

/* ─── Server Function ─────────────────────────────────────────────────── */

export const sendCompanionMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(companionInputSchema)
  .handler(async ({ data, context }): Promise<CompanionResponse> => {
    const { userId, supabase } = context;
    const requestId = data.requestId?.trim() || generateRequestId();
    let telemetryEmitted = false;

    try {
      /* 1. Authoritative Identity Resolution from Supabase */
      // Do NOT trust identity or profile claims from browser payload.
      let authoritativeProfile: Profile | null = null;
      if (supabase && userId) {
        const { data: profileRow } = await supabase
          .from("profiles")
          .select("name, goals, last_period, cycle_length, period_length")
          .eq("user_id", userId)
          .maybeSingle();

        if (profileRow) {
          authoritativeProfile = {
            name: profileRow.name ?? "",
            goals: profileRow.goals ?? [],
            lastPeriod: fromDateOnly(profileRow.last_period),
            cycleLength: profileRow.cycle_length ?? undefined,
            periodLength: profileRow.period_length ?? undefined,
          };
        }
      }

      /* 2. Authoritative Historical Logs from Supabase */
      // Select ONLY: log_date, mood, symptoms, water_glasses, on_period
      // Do NOT select: notes, journal content, arbitrary profile fields, auth info.
      const now = new Date();
      const { referenceDate, referenceDateISO: todayISO } = resolveCompanionReferenceDate(
        data.clientCheckIn?.clientDate,
        now,
      );

      const thirtyDaysAgo = new Date(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate() - 35,
        12,
        0,
        0,
      );
      const thirtyDaysAgoISO = `${thirtyDaysAgo.getFullYear()}-${String(thirtyDaysAgo.getMonth() + 1).padStart(2, "0")}-${String(thirtyDaysAgo.getDate()).padStart(2, "0")}`;

      const serverDailyRecords: DailyRecordInput[] = [];
      let serverMovementSessions: MergedMovementSession[] | null = null;
      let movementStorageError: string | null = null;
      let serverNourishPreferences: ServerNourishPreferences = null;
      let serverNourishPlan: ServerNourishPlan = null;

      if (supabase && userId) {
        const { data: initialDbLogs, error: dbLogsError } = await supabase
          .from("daily_logs")
          .select("log_date, mood, symptoms, water_glasses, on_period, period_status")
          .eq("user_id", userId)
          .gte("log_date", thirtyDaysAgoISO)
          .order("log_date", { ascending: false });

        let dbLogs: Array<{
          log_date: string;
          mood: string | null;
          symptoms: string[];
          water_glasses: number;
          on_period: boolean;
          period_status?: boolean | null;
        }> | null = initialDbLogs;

        if (
          dbLogsError &&
          String(dbLogsError.message ?? "").toLowerCase().includes("period_status")
        ) {
          const { data: legacyDbLogs } = await supabase
            .from("daily_logs")
            .select("log_date, mood, symptoms, water_glasses, on_period")
            .eq("user_id", userId)
            .gte("log_date", thirtyDaysAgoISO)
            .order("log_date", { ascending: false });
          dbLogs = legacyDbLogs;
        }

        if (dbLogs) {
          for (const row of dbLogs) {
            serverDailyRecords.push({
              date: row.log_date,
              mood: row.mood,
              symptoms: row.symptoms,
              waterGlasses: row.water_glasses,
              onPeriod:
                row.period_status !== undefined ? row.period_status === true : Boolean(row.on_period),
            });
          }
        }

        const { data: dbMoveSessions, error: moveError } = await supabase
          .from("movement_sessions")
          .select(
            "activity_id, activity_name, category, duration_seconds, completed_at, session_date, client_session_id",
          )
          .eq("user_id", userId)
          .gte("session_date", thirtyDaysAgoISO)
          .order("session_date", { ascending: false })
          .order("completed_at", { ascending: false });

        if (moveError) {
          movementStorageError = "cloud_query_error";
          console.error(
            "[Companion] Failed to fetch movement sessions from Supabase:",
            moveError.message,
          );
        } else if (dbMoveSessions) {
          serverMovementSessions = dbMoveSessions.map((row) => ({
            id: row.client_session_id,
            activityId: row.activity_id,
            activityName: row.activity_name,
            category: row.category ?? undefined,
            durationSeconds: row.duration_seconds,
            completedAt: new Date(row.completed_at).getTime(),
            dateKey: row.session_date,
          }));
        }

        const { data: dbNourishPrefs, error: nourishPrefsError } = await supabase
          .from("nourish_preferences")
          .select("dietary_preference, cuisines, cooking_time, wellness_goal, allergies, avoided_foods, liked_foods")
          .eq("user_id", userId)
          .maybeSingle();

        if (nourishPrefsError) {
          console.error(
            "[Companion] Failed to fetch nourish preferences from Supabase:",
            nourishPrefsError.message,
          );
        } else if (dbNourishPrefs) {
          serverNourishPreferences = {
            dietaryPreference: dbNourishPrefs.dietary_preference,
            cuisines: dbNourishPrefs.cuisines,
            cookingTime: dbNourishPrefs.cooking_time,
            wellnessGoal: dbNourishPrefs.wellness_goal,
            allergies: dbNourishPrefs.allergies,
            avoidedFoods: dbNourishPrefs.avoided_foods,
            likedFoods: dbNourishPrefs.liked_foods,
          };
        }

        const { data: dbNourishPlan, error: nourishPlanError } = await supabase
          .from("nourish_plans")
          .select("breakfast, lunch, snack, dinner, swaps")
          .eq("user_id", userId)
          .eq("plan_date", todayISO)
          .maybeSingle();

        if (nourishPlanError) {
          console.error(
            "[Companion] Failed to fetch nourish plan from Supabase:",
            nourishPlanError.message,
          );
        } else if (dbNourishPlan) {
          serverNourishPlan = {
            breakfast: dbNourishPlan.breakfast,
            lunch: dbNourishPlan.lunch,
            snack: dbNourishPlan.snack,
            dinner: dbNourishPlan.dinner,
            swaps: Array.isArray(dbNourishPlan.swaps) ? dbNourishPlan.swaps : [],
          };
        }
      }

      /* 3. Deterministic Merge of Server & Unsynced Client Data */
      // Server records are authoritative for all historical dates.
      // Client data is accepted ONLY for todayISO to bridge an unsynced local check-in or workout.
      const mergedDailyRecords = mergeDailyRecords({
        serverRecords: serverDailyRecords,
        clientCheckIn: data.clientCheckIn,
        todayISO,
      });

      const mergedMoveSessions = mergeMovementSessions({
        serverSessions: serverMovementSessions,
        clientTodayMovement: data.clientCheckIn?.todayMovement,
        clientMovementHistory: data.clientCheckIn?.movementHistory,
        todayISO,
      });

      const authoritativeTodayMovement =
        mergedMoveSessions !== null
          ? deriveTodayMovement(mergedMoveSessions, todayISO)
          : (data.clientCheckIn?.todayMovement ?? null);

      const mergedNourish = mergeNourishContext({
        serverPreferences: serverNourishPreferences,
        serverPlan: serverNourishPlan,
        clientNourish: data.clientNourish,
      });

      /* 4. Derive Recent Patterns & Summaries */
      const derivedHistorical = deriveHistoricalContext(mergedDailyRecords, {
        periodDays: 30,
        today: referenceDate,
        profile: authoritativeProfile,
      });

      /* 5. Strict Context Assembly & Sanitization */
      // Passes through the pure buildCompanionContext boundary.
      // Guarantees zero leakage of UUIDs, emails, auth tokens, passwords, sessions, DOB, notes, or journal entries.
      const sanitizedContext: CompanionContext = buildCompanionContext({
        profile: authoritativeProfile,
        todayDate: referenceDate,
        todayMood: data.clientCheckIn?.todayMood,
        todaySymptoms: data.clientCheckIn?.todaySymptoms,
        todayWaterGlasses: data.clientCheckIn?.todayWaterGlasses,
        hydrationStreak: data.clientCheckIn?.hydrationStreak,
        hydrationWeeklyAverage: data.clientCheckIn?.hydrationWeeklyAverage,
        isRestfulDay: data.clientCheckIn?.isRestfulDay,
        restfulDaysCountPastMonth: data.clientCheckIn?.restfulDaysCountPastMonth,
        todayMovement: authoritativeTodayMovement,
        movementHistory: mergedMoveSessions,
        movementStorageError,
        historical: derivedHistorical,
        nourish: mergedNourish,
      });

      /* 6. Validate & Authorize Client-Proposed or Inferred Read Action */
      let executedActionResult: CompanionActionResult | null = null;
      let canonicalReadReply: string | null = null;

      const candidateProposal = data.actionProposal ?? matchReadActionIntent(data.message);

      if (candidateProposal) {
        const proposalValidation = validateCompanionActionProposal(candidateProposal);
        if (proposalValidation.success) {
          const proposal = proposalValidation.data;
          // Verify it is strictly an approved read action from 1J-A
          if ((COMPANION_READ_ACTIONS as readonly string[]).includes(proposal.action)) {
            const readAction = proposal.action as CompanionReadAction;
            const actionExec = executeCompanionReadAction(readAction, sanitizedContext, {
              userMessage: data.message,
              payload: proposal.payload,
            });
            executedActionResult = actionExec;
            if (actionExec.status === "success") {
              canonicalReadReply = formatReadActionResponse(readAction, actionExec.data, {
                userMessage: data.message,
              });
            }
          }
        }
      }

      /* 6b. Move & Flow Direct Return (100% Deterministic, ZERO Gemini calls) */
      if (executedActionResult?.action === "get_move_recommendations") {
        const moveData =
          executedActionResult.status === "success"
            ? (executedActionResult.data as MoveRecommendationsReadData | undefined)
            : undefined;
        const moveReply =
          canonicalReadReply ||
          "I don't have a movement recommendation that feels like a safe match right now. Please take things gently and rest today. 🌸";

        const curatedRecommendations =
          !moveData?.hasSafetyPause && !moveData?.safetyNotice && moveData?.hasRecommendations
            ? resolveCuratedMoveRecommendations(moveData, data.message)
            : null;

        return {
          reply: moveReply,
          ok: true,
          activeContext: {
            source: null,
            surface: null,
            topic: "wellness",
            mealSlot: null,
            activeForTurns: 1,
          },
          nourishHandoff: null,
          moveRecommendations:
            curatedRecommendations && curatedRecommendations.length > 0
              ? curatedRecommendations
              : null,
          requestId,
        };
      }

      /* 7. Intent & Context Relevance Analysis */
      const validatedActiveContext = validateActiveConversationContext(data.activeContext);
      const relevancePlan = analyzeRelevance(data.message, data.history, validatedActiveContext);

      /* 7b. Milestone N7B: Direct Nourish Swap Intent Evaluation (100% Deterministic) */
      const swapEval = evaluateNourishSwapIntent({
        message: data.message,
        history: data.history,
        activeContext: validatedActiveContext,
        todayPlan: sanitizedContext.nourish?.todayPlan ?? null,
      });

      if (swapEval.type === "swap_handoff") {
        const nextActiveContext: ActiveConversationContext = {
          source: null,
          surface: null,
          topic: "nourish",
          mealSlot: swapEval.mealType,
          activeForTurns: 1,
        };
        return {
          reply: swapEval.reply,
          ok: true,
          activeContext: nextActiveContext,
          nourishHandoff: swapEval.handoff,
          requestId,
        };
      }

      if (swapEval.type === "empty_slot") {
        const nextActiveContext: ActiveConversationContext = {
          source: null,
          surface: null,
          topic: "nourish",
          mealSlot: swapEval.mealType,
          activeForTurns: 1,
        };
        return {
          reply: swapEval.reply,
          ok: true,
          activeContext: nextActiveContext,
          nourishHandoff: null,
          requestId,
        };
      }

      if (swapEval.type === "ambiguous_slot") {
        const nextActiveContext: ActiveConversationContext = {
          source: null,
          surface: null,
          topic: "nourish",
          mealSlot: null,
          activeForTurns: 1,
        };
        return {
          reply: swapEval.reply,
          ok: true,
          activeContext: nextActiveContext,
          nourishHandoff: null,
          requestId,
        };
      }

      /* 7c. Determine Effective Active Context with Immediate Meal-Slot Focus */
      const slotInMsg = extractMealType(data.message);
      const effectiveActiveContext: ActiveConversationContext | null = validatedActiveContext
        ? {
            ...validatedActiveContext,
            mealSlot:
              (validatedActiveContext.topic === "nourish" || relevancePlan.includeNourish) &&
              slotInMsg
                ? slotInMsg
                : (validatedActiveContext.mealSlot ?? slotInMsg ?? null),
          }
        : slotInMsg && relevancePlan.includeNourish
          ? {
              source: null,
              surface: null,
              topic: "nourish",
              mealSlot: slotInMsg,
              activeForTurns: 1,
            }
          : null;

      /* 8. Provider Execution (with sanitized read action grounding or fallback) */
      let reply: string;
      const startTime = Date.now();
      try {
        const provider = await getCompanionProvider();
        reply = await provider.generateReply({
          message: data.message,
          history: data.history,
          context: sanitizedContext,
          relevancePlan,
          activeContext: effectiveActiveContext,
          readActionResult: executedActionResult,
        });

        const durationMs = Date.now() - startTime;
        emitTelemetry({
          event: "companion_turn",
          status: "success",
          requestId,
          latencyBucket: bucketCompanionLatency(durationMs),
        });
        telemetryEmitted = true;
      } catch (providerError) {
        const durationMs = Date.now() - startTime;
        const isTimeout =
          durationMs >= 15_000 ||
          (providerError instanceof Error &&
            providerError.message.toLowerCase().includes("timed out"));

        emitTelemetry({
          event: "companion_turn",
          status: "fallback",
          requestId,
          latencyBucket: bucketCompanionLatency(durationMs, isTimeout),
          failureCategory: classifyGeminiFailure(providerError),
        });
        telemetryEmitted = true;

        if (canonicalReadReply) {
          reply = canonicalReadReply;
        } else {
          return {
            reply: SAFE_FALLBACK_REPLY,
            ok: false,
            activeContext: null,
            requestId,
          };
        }
      }

      /* 8b. False-Success Safety Rule: Sanitize any rogue write-claim completions */
      reply = sanitizeWriteSuccessClaims(reply, data.message);

      /* 9. Advance Ephemeral Active Conversation Context */
      let nextActiveContext: ActiveConversationContext | null = null;
      if (
        relevancePlan.intent.requiresSafetyPriority ||
        relevancePlan.intent.primaryIntent === "medical_concern" ||
        relevancePlan.intent.primaryIntent === "privacy_question"
      ) {
        // Safety and privacy concerns immediately clear active conversational context
        nextActiveContext = null;
      } else if (executedActionResult !== null) {
        // Milestone 1J-E: Seed active context from successful read action execution
        if (executedActionResult.status === "success" && data.actionProposal) {
          nextActiveContext = createActiveContextFromActionResult(
            data.actionProposal,
            executedActionResult,
          );
        } else {
          nextActiveContext = null;
        }
      } else if (effectiveActiveContext && isContextActive(effectiveActiveContext)) {
        // If explicit topic shift occurred, update the active topic
        const topicUpdated = relevancePlan.shiftedTopic
          ? updateActiveTopic(
              effectiveActiveContext,
              relevancePlan.shiftedTopic as ActiveConversationTopic,
            )
          : effectiveActiveContext;
        if (topicUpdated) {
          const isSlotSwitch =
            topicUpdated.topic === "nourish" &&
            slotInMsg &&
            validatedActiveContext?.mealSlot &&
            slotInMsg !== validatedActiveContext.mealSlot;

          const contextWithSlot: ActiveConversationContext = {
            ...topicUpdated,
            mealSlot:
              topicUpdated.topic === "nourish" && slotInMsg
                ? slotInMsg
                : (topicUpdated.mealSlot ?? null),
            activeForTurns: isSlotSwitch ? 1 : topicUpdated.activeForTurns,
          };
          // Advance turn count (expires to null after MAX_ACTIVE_TURNS = 3)
          nextActiveContext = isSlotSwitch
            ? contextWithSlot
            : advanceActiveContextTurns(contextWithSlot);
        } else {
          nextActiveContext = null;
        }
      } else if (relevancePlan.includeNourish) {
        nextActiveContext = {
          source: null,
          surface: null,
          topic: "nourish",
          mealSlot: slotInMsg ?? null,
          activeForTurns: 1,
        };
      }

      return {
        reply,
        ok: true,
        activeContext: nextActiveContext,
        nourishHandoff: null,
        requestId,
      };
    } catch (error) {
      if (!telemetryEmitted) {
        emitTelemetry({
          event: "companion_turn",
          status: "fallback",
          requestId,
          latencyBucket: "<250ms",
          failureCategory: classifyGeminiFailure(error),
        });
        telemetryEmitted = true;
      }

      return {
        reply: SAFE_FALLBACK_REPLY,
        ok: false,
        activeContext: null,
        requestId,
      };
    }
  });

/* ─── Write Action Authorization ───────────────────────────────────────── */

export const authorizeCompanionWriteActionSchema = z.object({
  proposal: companionActionProposalSchema,
});

export type AuthorizeCompanionWriteActionInput = z.infer<
  typeof authorizeCompanionWriteActionSchema
>;

export type AuthorizeCompanionWriteActionResult = {
  authorized: boolean;
  action?: CompanionWriteAction;
  error?: string;
};

/**
 * Server authorization boundary for Companion write actions.
 *
 * Enforces:
 * 1. Authenticated user session via requireSupabaseAuth
 * 2. Strict proposal schema validation
 * 3. Strict membership in COMPANION_WRITE_ACTIONS
 * 4. Zero duplicate database writes (canonical client stores handle mutation & sync)
 */
export const authorizeCompanionWriteAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(authorizeCompanionWriteActionSchema)
  .handler(async ({ data, context }): Promise<AuthorizeCompanionWriteActionResult> => {
    const { userId } = context;
    if (!userId) {
      return { authorized: false, error: "Authentication required." };
    }

    const proposalValidation = validateCompanionActionProposal(data.proposal);
    if (!proposalValidation.success) {
      return { authorized: false, error: proposalValidation.error };
    }

    const proposal = proposalValidation.data;
    if (!(COMPANION_WRITE_ACTIONS as readonly string[]).includes(proposal.action)) {
      return {
        authorized: false,
        error: `Action '${proposal.action}' is not an approved write action.`,
      };
    }

    return {
      authorized: true,
      action: proposal.action as CompanionWriteAction,
    };
  });
