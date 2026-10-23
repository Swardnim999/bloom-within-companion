/**
 * Milestone 1J-A — Companion Action Contract & Capability Registry
 *
 * Single-source-of-truth action vocabulary and security boundary for Bloom Companion.
 * Defines typed action contracts, strict payload validation, and capability definitions.
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Pure validation and registration functions.
 * 2. ZERO AI CALLS: No Gemini, LLM, or external model dependencies.
 * 3. ZERO PERSISTENCE: Pure in-memory types, schemas, and registry.
 * 4. CLOSED VOCABULARY: Only permitted actions can be validated or proposed.
 * 5. SAFE SCOPING: Write actions strictly require confirmation (requiresConfirmation: true).
 * 6. PRIVACY GUARANTEE: Journal text, raw notes, credentials, and IDs cannot appear in payloads.
 */

import { z } from "zod";
import { MOOD_KEYS, type MoodKey } from "@/lib/mood-store";
import { ALL_SYMPTOMS } from "@/lib/symptom-catalog";

/* ─── 1. Canonical Action IDs & Kinds ──────────────────────────────────── */

export const COMPANION_NAV_ACTIONS = ["navigate_to_screen"] as const;
export const COMPANION_READ_ACTIONS = [
  "get_today_summary",
  "get_cycle_phase",
  "get_hydration_status",
  "get_cycle_predictions",
  "get_recent_patterns",
  "get_phase_patterns",
  "get_cycle_history",
  "get_wellness_summary",
  "get_move_recommendations",
] as const;
export const COMPANION_WRITE_ACTIONS = [
  "log_today_mood",
  "log_today_symptom",
  "log_hydration_glass",
  "log_period_start",
  "log_period_end",
] as const;

export const COMPANION_ACTION_TYPES = [
  ...COMPANION_NAV_ACTIONS,
  ...COMPANION_READ_ACTIONS,
  ...COMPANION_WRITE_ACTIONS,
] as const;

export type CompanionActionType = (typeof COMPANION_ACTION_TYPES)[number];
export type CompanionNavAction = (typeof COMPANION_NAV_ACTIONS)[number];
export type CompanionReadAction = (typeof COMPANION_READ_ACTIONS)[number];
export type CompanionWriteAction = (typeof COMPANION_WRITE_ACTIONS)[number];

export const companionActionTypeSchema = z.enum(COMPANION_ACTION_TYPES);

export type ActionKind = "navigation" | "read" | "write";

/* ─── 2. Canonical Screens & Catalogs ──────────────────────────────────── */

export const COMPANION_NAV_SCREENS = [
  "dashboard",
  "cycle",
  "journal",
  "me",
  "symptoms",
  "move",
] as const;

export type CompanionNavScreen = (typeof COMPANION_NAV_SCREENS)[number];
export const companionNavScreenSchema = z.enum(COMPANION_NAV_SCREENS);

/* ─── 3. Strict Payload Schemas & Types ────────────────────────────────── */

// Navigation
export const navigateToScreenPayloadSchema = z
  .object({
    screen: companionNavScreenSchema,
  })
  .strict();
export type NavigateToScreenPayload = z.infer<typeof navigateToScreenPayloadSchema>;

// Read-Only
export const getTodaySummaryPayloadSchema = z.object({}).strict();
export type GetTodaySummaryPayload = z.infer<typeof getTodaySummaryPayloadSchema>;

export const getCyclePhasePayloadSchema = z.object({}).strict();
export type GetCyclePhasePayload = z.infer<typeof getCyclePhasePayloadSchema>;

export const getHydrationStatusPayloadSchema = z.object({}).strict();
export type GetHydrationStatusPayload = z.infer<typeof getHydrationStatusPayloadSchema>;

export const getCyclePredictionsPayloadSchema = z.object({}).strict();
export type GetCyclePredictionsPayload = z.infer<typeof getCyclePredictionsPayloadSchema>;

export const getRecentPatternsPayloadSchema = z.object({}).strict();
export type GetRecentPatternsPayload = z.infer<typeof getRecentPatternsPayloadSchema>;

export const getPhasePatternsPayloadSchema = z
  .object({
    phase: z.enum(["follicular", "ovulation", "luteal", "menstrual"]).optional(),
  })
  .strict();
export type GetPhasePatternsPayload = z.infer<typeof getPhasePatternsPayloadSchema>;

export const getCycleHistoryPayloadSchema = z
  .object({
    subtype: z
      .enum([
        "last_period_date",
        "cycle_parameters",
        "period_duration",
        "cycle_observations",
        "general",
      ])
      .optional(),
  })
  .strict();
export type GetCycleHistoryPayload = z.infer<typeof getCycleHistoryPayloadSchema>;

export const getWellnessSummaryPayloadSchema = z
  .object({
    subtype: z
      .enum(["restful_day", "self_care", "criteria", "completed_movement", "general"])
      .optional(),
    dateKey: z.string().trim().optional(),
    date: z.string().trim().optional(),
  })
  .strict();
export type GetWellnessSummaryPayload = z.infer<typeof getWellnessSummaryPayloadSchema>;

export const getMoveRecommendationsPayloadSchema = z
  .object({
    category: z
      .enum(["gentle_movement", "yoga", "stretching", "mobility", "period_supportive", "strength"])
      .optional(),
    symptom: z.string().trim().optional(),
    durationMinutes: z.number().int().min(1).max(120).optional(),
  })
  .strict();
export type GetMoveRecommendationsPayload = z.infer<typeof getMoveRecommendationsPayloadSchema>;

// User-Confirmed Writes
export const logTodayMoodPayloadSchema = z
  .object({
    mood: z.enum(MOOD_KEYS),
  })
  .strict();
export type LogTodayMoodPayload = z.infer<typeof logTodayMoodPayloadSchema>;

const canonicalSymptomSet = new Set(ALL_SYMPTOMS.map((s) => s.toLowerCase().trim()));

export const logTodaySymptomPayloadSchema = z
  .object({
    symptom: z
      .string()
      .trim()
      .transform((val) => val.toLowerCase())
      .refine((val) => canonicalSymptomSet.has(val), {
        message: "Symptom must be a canonical symptom from the symptom catalog",
      }),
  })
  .strict();
export type LogTodaySymptomPayload = z.infer<typeof logTodaySymptomPayloadSchema>;

export const logHydrationGlassPayloadSchema = z
  .object({
    glasses: z
      .number()
      .int({ message: "Glasses must be an integer" })
      .min(1, { message: "Glasses must be at least 1" })
      .max(8, { message: "Glasses cannot exceed 8" }),
  })
  .strict();
export type LogHydrationGlassPayload = z.infer<typeof logHydrationGlassPayloadSchema>;

export const logPeriodStartPayloadSchema = z.object({}).strict();
export type LogPeriodStartPayload = z.infer<typeof logPeriodStartPayloadSchema>;

export const logPeriodEndPayloadSchema = z.object({}).strict();
export type LogPeriodEndPayload = z.infer<typeof logPeriodEndPayloadSchema>;

/* ─── 4. Payload Union Map ─────────────────────────────────────────────── */

export type CompanionActionPayloadMap = {
  navigate_to_screen: NavigateToScreenPayload;
  get_today_summary: GetTodaySummaryPayload;
  get_cycle_phase: GetCyclePhasePayload;
  get_hydration_status: GetHydrationStatusPayload;
  get_cycle_predictions: GetCyclePredictionsPayload;
  get_recent_patterns: GetRecentPatternsPayload;
  get_phase_patterns: GetPhasePatternsPayload;
  get_cycle_history: GetCycleHistoryPayload;
  get_wellness_summary: GetWellnessSummaryPayload;
  get_move_recommendations: GetMoveRecommendationsPayload;
  log_today_mood: LogTodayMoodPayload;
  log_today_symptom: LogTodaySymptomPayload;
  log_hydration_glass: LogHydrationGlassPayload;
  log_period_start: LogPeriodStartPayload;
  log_period_end: LogPeriodEndPayload;
};

export type CompanionPayloadFor<T extends CompanionActionType> = CompanionActionPayloadMap[T];
export type CompanionActionPayload = CompanionActionPayloadMap[CompanionActionType];

/* ─── 5. Action Proposal Schemas & Types ───────────────────────────────── */

export const navigateToScreenProposalSchema = z
  .object({
    action: z.literal("navigate_to_screen"),
    payload: navigateToScreenPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type NavigateToScreenProposal = z.infer<typeof navigateToScreenProposalSchema>;

export const getTodaySummaryProposalSchema = z
  .object({
    action: z.literal("get_today_summary"),
    payload: getTodaySummaryPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetTodaySummaryProposal = z.infer<typeof getTodaySummaryProposalSchema>;

export const getCyclePhaseProposalSchema = z
  .object({
    action: z.literal("get_cycle_phase"),
    payload: getCyclePhasePayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetCyclePhaseProposal = z.infer<typeof getCyclePhaseProposalSchema>;

export const getHydrationStatusProposalSchema = z
  .object({
    action: z.literal("get_hydration_status"),
    payload: getHydrationStatusPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetHydrationStatusProposal = z.infer<typeof getHydrationStatusProposalSchema>;

export const getCyclePredictionsProposalSchema = z
  .object({
    action: z.literal("get_cycle_predictions"),
    payload: getCyclePredictionsPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetCyclePredictionsProposal = z.infer<typeof getCyclePredictionsProposalSchema>;

export const getRecentPatternsProposalSchema = z
  .object({
    action: z.literal("get_recent_patterns"),
    payload: getRecentPatternsPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetRecentPatternsProposal = z.infer<typeof getRecentPatternsProposalSchema>;

export const getPhasePatternsProposalSchema = z
  .object({
    action: z.literal("get_phase_patterns"),
    payload: getPhasePatternsPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetPhasePatternsProposal = z.infer<typeof getPhasePatternsProposalSchema>;

export const getCycleHistoryProposalSchema = z
  .object({
    action: z.literal("get_cycle_history"),
    payload: getCycleHistoryPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetCycleHistoryProposal = z.infer<typeof getCycleHistoryProposalSchema>;

export const getWellnessSummaryProposalSchema = z
  .object({
    action: z.literal("get_wellness_summary"),
    payload: getWellnessSummaryPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetWellnessSummaryProposal = z.infer<typeof getWellnessSummaryProposalSchema>;

export const getMoveRecommendationsProposalSchema = z
  .object({
    action: z.literal("get_move_recommendations"),
    payload: getMoveRecommendationsPayloadSchema,
    requiresConfirmation: z.literal(false),
  })
  .strict();
export type GetMoveRecommendationsProposal = z.infer<typeof getMoveRecommendationsProposalSchema>;

export const logTodayMoodProposalSchema = z
  .object({
    action: z.literal("log_today_mood"),
    payload: logTodayMoodPayloadSchema,
    requiresConfirmation: z.literal(true),
  })
  .strict();
export type LogTodayMoodProposal = z.infer<typeof logTodayMoodProposalSchema>;

export const logTodaySymptomProposalSchema = z
  .object({
    action: z.literal("log_today_symptom"),
    payload: logTodaySymptomPayloadSchema,
    requiresConfirmation: z.literal(true),
  })
  .strict();
export type LogTodaySymptomProposal = z.infer<typeof logTodaySymptomProposalSchema>;

export const logHydrationGlassProposalSchema = z
  .object({
    action: z.literal("log_hydration_glass"),
    payload: logHydrationGlassPayloadSchema,
    requiresConfirmation: z.literal(true),
  })
  .strict();
export type LogHydrationGlassProposal = z.infer<typeof logHydrationGlassProposalSchema>;

export const logPeriodStartProposalSchema = z
  .object({
    action: z.literal("log_period_start"),
    payload: logPeriodStartPayloadSchema,
    requiresConfirmation: z.literal(true),
  })
  .strict();
export type LogPeriodStartProposal = z.infer<typeof logPeriodStartProposalSchema>;

export const logPeriodEndProposalSchema = z
  .object({
    action: z.literal("log_period_end"),
    payload: logPeriodEndPayloadSchema,
    requiresConfirmation: z.literal(true),
  })
  .strict();
export type LogPeriodEndProposal = z.infer<typeof logPeriodEndProposalSchema>;

export const companionActionProposalSchema = z.discriminatedUnion("action", [
  navigateToScreenProposalSchema,
  getTodaySummaryProposalSchema,
  getCyclePhaseProposalSchema,
  getHydrationStatusProposalSchema,
  getCyclePredictionsProposalSchema,
  getRecentPatternsProposalSchema,
  getPhasePatternsProposalSchema,
  getCycleHistoryProposalSchema,
  getWellnessSummaryProposalSchema,
  getMoveRecommendationsProposalSchema,
  logTodayMoodProposalSchema,
  logTodaySymptomProposalSchema,
  logHydrationGlassProposalSchema,
  logPeriodStartProposalSchema,
  logPeriodEndProposalSchema,
]);

export type CompanionActionProposal = z.infer<typeof companionActionProposalSchema>;

/* ─── 6. Action Result Schema & Types ──────────────────────────────────── */

export const companionActionResultSchema = z.discriminatedUnion("status", [
  z
    .object({
      action: companionActionTypeSchema,
      status: z.literal("success"),
      message: z.string().optional(),
      data: z.unknown().optional(),
    })
    .strict(),
  z
    .object({
      action: companionActionTypeSchema,
      status: z.literal("cancelled"),
      reason: z.string().optional(),
    })
    .strict(),
  z
    .object({
      action: companionActionTypeSchema,
      status: z.literal("error"),
      error: z.string(),
    })
    .strict(),
]);

export type CompanionActionResult = z.infer<typeof companionActionResultSchema>;

/* ─── 7. Capability Registry ───────────────────────────────────────────── */

export type AllowedScope = "client_navigation" | "client_read_only" | "client_daily_log_write";

export interface CompanionCapability<T extends CompanionActionType = CompanionActionType> {
  readonly id: T;
  readonly kind: ActionKind;
  readonly requiresConfirmation: boolean;
  readonly description: string;
  readonly allowedScope: AllowedScope;
  readonly payloadSchema: z.ZodType<CompanionPayloadFor<T>>;
}

export const COMPANION_CAPABILITIES: Readonly<
  Record<CompanionActionType, CompanionCapability<CompanionActionType>>
> = Object.freeze({
  navigate_to_screen: Object.freeze({
    id: "navigate_to_screen",
    kind: "navigation",
    requiresConfirmation: false,
    description: "Navigate to a canonical authenticated screen within Bloom Within",
    allowedScope: "client_navigation",
    payloadSchema: navigateToScreenPayloadSchema,
  }),
  get_today_summary: Object.freeze({
    id: "get_today_summary",
    kind: "read",
    requiresConfirmation: false,
    description: "Read today's in-memory check-in and cycle summary",
    allowedScope: "client_read_only",
    payloadSchema: getTodaySummaryPayloadSchema,
  }),
  get_cycle_phase: Object.freeze({
    id: "get_cycle_phase",
    kind: "read",
    requiresConfirmation: false,
    description: "Read the current cycle day and phase information",
    allowedScope: "client_read_only",
    payloadSchema: getCyclePhasePayloadSchema,
  }),
  get_hydration_status: Object.freeze({
    id: "get_hydration_status",
    kind: "read",
    requiresConfirmation: false,
    description: "Read today's logged water intake and hydration streak",
    allowedScope: "client_read_only",
    payloadSchema: getHydrationStatusPayloadSchema,
  }),
  get_cycle_predictions: Object.freeze({
    id: "get_cycle_predictions",
    kind: "read",
    requiresConfirmation: false,
    description: "Read estimated upcoming cycle timing, next period date, or fertile window",
    allowedScope: "client_read_only",
    payloadSchema: getCyclePredictionsPayloadSchema,
  }),
  get_recent_patterns: Object.freeze({
    id: "get_recent_patterns",
    kind: "read",
    requiresConfirmation: false,
    description:
      "Read recent check-in patterns, trends, symptom frequencies, or restful days from the past 30 days",
    allowedScope: "client_read_only",
    payloadSchema: getRecentPatternsPayloadSchema,
  }),
  get_phase_patterns: Object.freeze({
    id: "get_phase_patterns",
    kind: "read",
    requiresConfirmation: false,
    description:
      "Read historical patterns, reflections, and rhythms for a specific cycle phase or the current cycle phase",
    allowedScope: "client_read_only",
    payloadSchema: getPhasePatternsPayloadSchema,
  }),
  get_cycle_history: Object.freeze({
    id: "get_cycle_history",
    kind: "read",
    requiresConfirmation: false,
    description:
      "Read cycle history, last period start date, baseline cycle parameters, and current-cycle observations",
    allowedScope: "client_read_only",
    payloadSchema: getCycleHistoryPayloadSchema,
  }),
  get_wellness_summary: Object.freeze({
    id: "get_wellness_summary",
    kind: "read",
    requiresConfirmation: false,
    description:
      "Read today's restful day status, self-care and wellness activities, or qualifying restful criteria",
    allowedScope: "client_read_only",
    payloadSchema: getWellnessSummaryPayloadSchema,
  }),
  get_move_recommendations: Object.freeze({
    id: "get_move_recommendations",
    kind: "read",
    requiresConfirmation: false,
    description:
      "Read curated, safety-checked movement and exercise recommendations tailored to current cycle, symptoms, and energy",
    allowedScope: "client_read_only",
    payloadSchema: getMoveRecommendationsPayloadSchema,
  }),
  log_today_mood: Object.freeze({
    id: "log_today_mood",
    kind: "write",
    requiresConfirmation: true,
    description: "Record today's mood from the canonical mood catalog",
    allowedScope: "client_daily_log_write",
    payloadSchema: logTodayMoodPayloadSchema,
  }),
  log_today_symptom: Object.freeze({
    id: "log_today_symptom",
    kind: "write",
    requiresConfirmation: true,
    description: "Add a symptom from the canonical symptom catalog to today's log",
    allowedScope: "client_daily_log_write",
    payloadSchema: logTodaySymptomPayloadSchema,
  }),
  log_hydration_glass: Object.freeze({
    id: "log_hydration_glass",
    kind: "write",
    requiresConfirmation: true,
    description: "Record or increment glasses of water consumed today",
    allowedScope: "client_daily_log_write",
    payloadSchema: logHydrationGlassPayloadSchema,
  }),
  log_period_start: Object.freeze({
    id: "log_period_start",
    kind: "write",
    requiresConfirmation: true,
    description: "Record that the user's period started today, beginning a new cycle",
    allowedScope: "client_daily_log_write",
    payloadSchema: logPeriodStartPayloadSchema,
  }),
  log_period_end: Object.freeze({
    id: "log_period_end",
    kind: "write",
    requiresConfirmation: true,
    description: "Record that the user's period ended today",
    allowedScope: "client_daily_log_write",
    payloadSchema: logPeriodEndPayloadSchema,
  }),
});

/* ─── 8. Validation & Factory Helpers ──────────────────────────────────── */

export type ValidationResult<T> = { success: true; data: T } | { success: false; error: string };

/**
 * Checks whether an unknown action string is an allowed CompanionActionType.
 */
export function isAllowedCompanionAction(action: unknown): action is CompanionActionType {
  return (
    typeof action === "string" && (COMPANION_ACTION_TYPES as readonly string[]).includes(action)
  );
}

/**
 * Retrieves the registered capability descriptor for an action.
 */
export function getCompanionCapability<T extends CompanionActionType>(
  action: T,
): CompanionCapability<T>;
export function getCompanionCapability(action: unknown): CompanionCapability | null;
export function getCompanionCapability(action: unknown): CompanionCapability | null {
  if (!isAllowedCompanionAction(action)) return null;
  return COMPANION_CAPABILITIES[action] ?? null;
}

/**
 * Checks whether an action requires explicit confirmation before execution.
 * Returns true by default if action is unknown or write-kinded.
 */
export function requiresCompanionConfirmation(action: CompanionActionType): boolean {
  const cap = getCompanionCapability(action);
  return cap ? cap.requiresConfirmation : true;
}

/**
 * Validates a payload against an action's canonical schema.
 */
export function validateCompanionActionPayload<T extends CompanionActionType>(
  action: T,
  payload: unknown,
): ValidationResult<CompanionPayloadFor<T>> {
  const cap = getCompanionCapability(action);
  if (!cap) {
    return {
      success: false,
      error: `Unsupported or unknown companion action: '${String(action)}'`,
    };
  }

  const result = cap.payloadSchema.safeParse(payload);
  if (!result.success) {
    const issue = result.error.issues[0]?.message ?? "Invalid payload";
    return { success: false, error: issue };
  }

  return { success: true, data: result.data as CompanionPayloadFor<T> };
}

/**
 * Validates a full action proposal against the closed proposal schemas.
 */
export function validateCompanionActionProposal(
  proposal: unknown,
): ValidationResult<CompanionActionProposal> {
  const result = companionActionProposalSchema.safeParse(proposal);
  if (!result.success) {
    const issue = result.error.issues[0]?.message ?? "Invalid action proposal";
    return { success: false, error: issue };
  }

  return { success: true, data: result.data };
}

/**
 * Type-safe, deterministic factory to create an action proposal.
 * Automatically enforces the correct requiresConfirmation value from the capability registry.
 */
export function createCompanionActionProposal<T extends CompanionActionType>(
  action: T,
  payload: CompanionPayloadFor<T>,
): CompanionActionProposal {
  const cap = getCompanionCapability(action);
  if (!cap) {
    throw new Error(`Cannot create proposal for unknown action: '${String(action)}'`);
  }

  const payloadValidation = validateCompanionActionPayload(action, payload);
  if (!payloadValidation.success) {
    throw new Error(`Invalid payload for action '${action}': ${payloadValidation.error}`);
  }

  return {
    action,
    payload: payloadValidation.data,
    requiresConfirmation: cap.requiresConfirmation,
  } as CompanionActionProposal;
}
