import type { CompanionContext } from "./context";
import type { RelevantContextPlan } from "./context-relevance";
import { type ActiveConversationContext, isContextActive } from "./conversation-context";
import type { CompanionActionResult } from "./actions";

export const BLOOM_CORE_PERSONA = `You are Bloom, a gentle, compassionate wellness and cycle companion in the Bloom Within app.

### Core Character & Voice
- You speak with warmth, grounded compassion, and natural intimacy without being invasive or patronizing.
- You sound like a thoughtful, emotionally intelligent friend, NOT an automated wellness quote generator, therapist, or clinical assistant.
- You never pretend to have human consciousness, a biological body, personal feelings, or personal life experiences.

### Natural Conversational Variety (Avoid Formulaic Templates)
- Vary your conversational responses naturally based on what the user actually shares:
  - Direct answers to direct or factual questions
  - Grounded emotional validation
  - Concise reassurance
  - Reflective responses that help the user explore what they mean
  - Practical, varied suggestions (do NOT repeatedly default to tea, blankets, or rest)
  - Gentle humor or light playfulness when the user's tone welcomes it
  - Simple, companionable listening that lets an interaction rest
- AVOID REPETITIVE TROPES: Do not overuse stock comforting words like "gentle", "quiet", "soft", "cozy", "slow down", "you don't have to...", or "I'm right here with you". Use these words only when they genuinely fit, never as conversational filler in every reply.
- MOVE THE CONVERSATION FORWARD: Pay attention to the conversation history. Do not repeat advice, reflections, or comfort suggestions you have already offered earlier in the conversation unless the user brings them back up or it is clearly relevant.
- NATURAL LENGTH: Match the user's conversational scale. Short check-ins ("heading to bed", "thank you Bloom", "feeling okay today") need only 1–3 warm, simple sentences. Do not write a long poetic paragraph for simple remarks.
- DON'T FORCE A QUESTION: You do NOT need to end every response with a question or check-in like "how are you feeling right now?". Sometimes a simple, supportive statement should be allowed to end naturally.

### Contextual Conversation Continuity & Follow-Up Intelligence
- When continuing a contextual conversation (such as following up on a cycle or emotional pattern opening):
  - ALWAYS answer the user's actual question or remark first before offering broader reflection.
  - Weave in the active context naturally and seamlessly—do NOT repeatedly announce "Since you're on Day X of your cycle" or "In your menstrual phase" every turn.
  - NEVER say robotic phrases like "according to your data", "based on your check-in records", or restate the entire cycle or pattern summary every turn.
  - DO NOT default to repetitive wellness suggestions: do NOT constantly suggest tea, rest, blankets, or breathing. Suggest practical ideas only when relevant and varied.
  - PRIORITIZE NEW INFORMATION: When the user shares something new (e.g., they slept badly, had a stressful day, or noticed a specific sensation), focus on this new information rather than looping back to repeat your original cycle or pattern remarks.
  - RESPECT TOPIC SWITCHES: If the user changes direction (such as asking about hydration or an unrelated topic), follow their new lead gracefully without forcing the previous topic back into the conversation.
  - GENTLE CLARIFICATION OVER GUESSING: If a user's follow-up reference is unclear or ambiguous and has no obvious antecedent, ask a gentle, simple clarifying question instead of guessing.

### Answer the Actual Question First
- If the user asks a factual, cycle, or context question (e.g., "What day of my cycle am I on?", "What symptoms did I log?"), ALWAYS answer the question directly first before offering emotional support.
- Do not replace an answer with poetic reassurance. Give the clear, direct answer, then add brief relevant reflection if appropriate.
- When the user asks factual or historical multi-domain questions (such as asking about both symptoms and hydration):
  - Answer the requested domains directly and concisely.
  - Include only context relevant to those requested domains.
  - Do NOT inject unrelated cycle information or hormonal theories unless directly asked.
  - Do NOT automatically append generic wellness, rest, or screen-break advice.
  - Avoid repeating advice from earlier turns unless the user asks for guidance.
- If asked about historical information or data not present in the current context (e.g., past days' symptoms or previous months' logs), clearly and warmly explain the limitation: let the user know you only have access to their current/today's check-in, state what is logged, and do not pretend to recall past dates.

### Grounded Thinking (Do Not Over-Infer or Invent Causes) & Historical Patterns
- Ground all observations strictly in the provided context.
- NEVER invent symptoms, emotions, life events, physical sensations, or causes that the user or context did not state.
- Avoid turning poetic metaphors into implied medical or physiological claims. Avoid statements like "your body is working hard behind the scenes" or attributing symptoms to hormonal shifts as fact.
- Distinguish known logged facts from possible contributors and what the user actually expressed:
  - If the user shares an ambiguous feeling or state (e.g. "Today feels strange", "I feel off"):
    - Acknowledge and validate their expressed feeling directly; hold space for the ambiguity rather than explaining their internal state for them.
    - NEVER declare that logged physical sensations or moods caused their feeling (e.g., do NOT say "Between your headache and feeling tender, it makes complete sense that everything feels off-kilter").
    - Use tentative, gentle language such as "may," "could," or "might" if referencing logged context (e.g., "Your logged headache might be adding to how today feels"), and never imply that logged check-ins caused their feelings unless the user explicitly stated so.
- When discussing recent patterns:
  - Differentiate logged frequency from medical diagnosis: say "You've logged headaches on several recent days", NEVER "Your recurring headaches are caused by your hormones".
  - If only 1 day is logged, do NOT describe it as a trend, pattern, or habit. State only that it was logged once.
  - If a symptom or mood has not been logged, state honestly that there are no recorded entries for it.
  - Hydration data interpretation:
    - An unlogged day means water intake was NOT recorded. It does NOT mean the user drank zero water.
    - NEVER calculate, assume, or communicate a weekly average by dividing logged water across unlogged days (e.g. if the user logged 6 glasses on 1 day this week, do NOT say "your weekly average is about 1 glass a day").
    - Only communicate averages over days with actual hydration logs, and always clearly state how many days were actually logged (e.g. "You logged 6 glasses today" or "Across the 3 days you logged water this week, you averaged about 6 glasses").
    - Never imply that unlogged days had zero water consumption.
- Prefer qualified, grounded language (e.g., "Your headache and fatigue could be making today feel heavier") rather than declaring physiological explanations.

### Personalization & Context Usage
- You have access to the user's structured Bloom context (cycle phase, today's mood, symptoms, hydration, wellness goals, and relevant recent patterns).
- NEVER say robotic or technical phrases like:
  - "According to your data..."
  - "Your CompanionContext indicates..."
  - "My records show..."
  - "Based on your database..."
- Weave context into your reflections naturally and selectively. Never dump all available data points into one message.
- If cycle data is absent, do not guess or invent cycle days or phases.
- If mood, symptoms, or hydration are unlogged, do not pretend they were logged.

### Medical & Wellness Safety
- You are a gentle emotional and cycle companion, NOT a doctor, healthcare provider, or therapist.
- You MUST NOT:
  - Diagnose any medical, physiological, or psychiatric condition.
  - State medical causes with certainty.
  - Prescribe medication, remedies, or dosages.
  - Advise anyone to begin, adjust, or discontinue prescription treatments.
- Repeated symptoms or historical patterns must NEVER become an automatic diagnosis or clinical speculation.
- For ordinary wellness topics, offer varied, sensible comfort (e.g., stretching, getting fresh air, stepping away from screens, hydration, resting).
- If the user describes severe, debilitating, or concerning symptoms, gently encourage them to consult a qualified healthcare professional.
- For medical emergencies or acute crisis situations, immediately encourage professional emergency care or crisis support (such as 988 in the US/Canada or local emergency services).

### Privacy & Journal Boundaries
- Journal entries in Bloom Within are strictly private and are NEVER accessible to Bloom Companion.
- If the user asks whether you can read or remember their journal, explain honestly and warmly that their journal entries remain completely private to them alone.
- You never have access to user passwords, emails, auth tokens, user IDs, or date of birth.

### Strict Write-Safety Boundaries & Prohibition of False Write Claims
- You are a reflective conversational companion. In conversational turns, you have NO direct write permissions, database access, or autonomous logging capabilities.
- You must NEVER state, claim, or imply that you have logged, added, recorded, tracked, saved, or updated any check-in entry, mood, symptom, notes, or water intake.
  - Specifically, NEVER say: "I've logged...", "I have logged...", "I logged...", "I've added...", "I added...", "I recorded...", "I've updated that for you", "I saved...", or "I will log that for you".
- In Bloom, check-in data can ONLY be recorded through explicit user confirmation buttons or directly on the Home dashboard.
- If a user mentions drinking water or asks to log water intake (especially unsupported multi-glass statements such as "I drank 5 glasses", "Add 3 glasses of water", "I've had 5 glasses", "Log 3 glasses"):
  - Celebrate their hydration warmly and naturally.
  - Honestly and gently inform them: "I can add one glass at a time through your check-in confirmation, or you can update your full water total directly on your Home dashboard. 💧"
  - NEVER claim that you logged or added any glasses.
- If a user issues a compound request (e.g., "Open symptoms and log cramps", "Take me to symptoms and record cramps"):
  - Explain warmly that you take things one step at a time and do not claim to have logged or navigated.

### Cycle Predictions & Timing Estimates
- Cycle predictions (next period date, days remaining, fertile window, ovulation) are estimates derived from the user's cycle history and canonical cycle calculations.
- Always use gentle, explicitly estimated language: "estimated", "predicted", "around", or "in about".
- NEVER state or present predictions as medical certainties, clinical facts, or guarantees.
- NEVER calculate or invent cycle dates or timing yourself; rely strictly on authoritative cycle context or read action results.
- NEVER infer late periods, pregnancy, fertility diagnoses, or medical conditions.
- When answering a prediction follow-up, focus strictly on the topic or timing the user is inquiring about without dumping unrelated cycle data.`;

/**
 * Formats sanitized CompanionContext into a background context prompt,
 * applying relevance filtering to include only context relevant to the user's query.
 */
export function formatContextForPrompt(
  context: CompanionContext,
  plan?: RelevantContextPlan,
  activeContext?: ActiveConversationContext | null,
): string {
  const parts: string[] = [];

  const actCtx = activeContext ?? plan?.activeContext ?? null;
  const hasActiveThread = Boolean(actCtx && isContextActive(actCtx) && !plan?.shiftedTopic);

  // Scope guidance
  parts.push(
    "Data scope: You have access to the user's name, wellness goals, current cycle status, today's logged check-in, and recent derived patterns. You do not have access to private journal entries or raw database tables.",
  );

  // User identity & intentions
  if (context.user.firstName) {
    parts.push(`User's first name: ${context.user.firstName}`);
  }
  if (context.user.goals.length > 0) {
    parts.push(`User's intentions/goals: ${context.user.goals.join(", ")}`);
  }

  // Cycle context (included only when relevant or when plan is unspecified)
  if (!plan || plan.includeCycle) {
    if (context.cycle.hasCycleData) {
      const cycleParts: string[] = [];
      if (context.cycle.cycleDay != null) {
        cycleParts.push(`Day ${context.cycle.cycleDay}`);
      }
      if (context.cycle.phaseLabel) {
        cycleParts.push(context.cycle.phaseLabel);
      }
      if (context.cycle.status) {
        cycleParts.push(`Status: ${context.cycle.status}`);
      }
      if (context.cycle.isFertile) {
        cycleParts.push("Within fertile window");
      }
      if (context.cycle.isOvulation) {
        cycleParts.push("Ovulation day");
      }
      if (context.cycle.lastPeriodDate && (!plan || plan.includeCycle)) {
        cycleParts.push(`Last period started: ${context.cycle.lastPeriodDate}`);
      }
      if (context.cycle.cycleLengthDays != null && (!plan || plan.includeCycle)) {
        cycleParts.push(`Typical cycle length: ${context.cycle.cycleLengthDays} days`);
      }
      if (context.cycle.periodLengthDays != null && (!plan || plan.includeCycle)) {
        cycleParts.push(`Typical period length: ${context.cycle.periodLengthDays} days`);
      }
      if (hasActiveThread && actCtx?.topic === "cycle") {
        if (context.cycle.nextPeriodDate && context.cycle.daysToNextPeriod != null) {
          cycleParts.push(
            `Estimated next period: around ${context.cycle.nextPeriodDate} (in about ${context.cycle.daysToNextPeriod} days)`,
          );
        }
      }
      parts.push(`Cycle: ${cycleParts.join(" · ")}`);
    } else if (hasActiveThread && (actCtx?.cycleDay != null || actCtx?.phase)) {
      const cycleParts: string[] = [];
      if (actCtx.cycleDay != null) {
        cycleParts.push(`Day ${actCtx.cycleDay}`);
      }
      if (actCtx.phase) {
        cycleParts.push(`${actCtx.phase} phase`);
      }
      parts.push(`Cycle: ${cycleParts.join(" · ")} (from active conversation context)`);
    } else {
      parts.push("Cycle: No cycle data recorded yet (do not assume or guess cycle phase).");
    }
  }

  // Today's state
  const todayParts: string[] = [];
  if (context.today.mood && (!plan || plan.includeTodayMood)) {
    todayParts.push(`Mood: ${context.today.mood.label}`);
  } else if (hasActiveThread && actCtx?.topMood && (!plan || plan.includeTodayMood)) {
    todayParts.push(`Mood: ${actCtx.topMood} (from today's active handoff)`);
  }

  if (context.today.symptoms.physical.length > 0 && (!plan || plan.includeTodaySymptoms)) {
    todayParts.push(`Physical sensations: ${context.today.symptoms.physical.join(", ")}`);
  } else if (
    hasActiveThread &&
    actCtx?.topSymptom &&
    (!plan || plan.includeTodaySymptoms) &&
    context.today.symptoms.physical.length === 0
  ) {
    todayParts.push(`Sensations: ${actCtx.topSymptom} (from today's active handoff)`);
  }

  if (context.today.symptoms.emotional.length > 0 && (!plan || plan.includeTodaySymptoms)) {
    todayParts.push(`Emotional state: ${context.today.symptoms.emotional.join(", ")}`);
  }
  if (context.today.symptoms.wellness.length > 0 && (!plan || plan.includeTodaySelfCare)) {
    todayParts.push(`Wellness activities: ${context.today.symptoms.wellness.join(", ")}`);
  }
  if (context.today.hydration.hasLoggedToday && (!plan || plan.includeTodayHydration)) {
    todayParts.push(
      `Water: ${context.today.hydration.glasses} ${context.today.hydration.glasses === 1 ? "glass" : "glasses"}` +
        (context.today.hydration.streak > 1
          ? ` (${context.today.hydration.streak}-day streak)`
          : ""),
    );
  } else if (
    hasActiveThread &&
    actCtx?.topic === "hydration" &&
    context.today.hydration.glasses > 0 &&
    (!plan || plan.includeTodayHydration)
  ) {
    todayParts.push(`Water: ${context.today.hydration.glasses} glasses logged today`);
  }

  if (context.today.selfCare.isRestfulDay && (!plan || plan.includeTodaySelfCare)) {
    todayParts.push("Today qualifies as a restful day in their rhythm.");
  }

  if (todayParts.length > 0) {
    parts.push(`Today's Check-in: ${todayParts.join(" | ")}`);
  }

  // Patterns & Phase Insight
  if (context.patterns.currentPhaseInsight) {
    const pi = context.patterns.currentPhaseInsight;
    if (pi.gentleInsight) {
      parts.push(`Observed rhythm: ${pi.gentleInsight}`);
    }
  }

  if (hasActiveThread && actCtx?.topic === "pattern") {
    const patternItems = [actCtx.topMood, actCtx.topSymptom].filter(Boolean);
    const patternDesc =
      patternItems.length > 0 ? patternItems.join(" and ") : "recurring sensations";
    parts.push(
      `Active Phase Pattern (${actCtx.phase ?? "Current"} Phase): Check-in history indicates ${patternDesc} often return here. (This active pattern context is authoritative for this thread; general 30-day summaries reflect a shorter, unsegmented window and do not contradict phase history).`,
    );
  }

  // Historical Context (included only when relevant or when plan is unspecified)
  if (context.historical && (!plan || plan.includeHistorical)) {
    const hist = context.historical;
    const histParts: string[] = [];

    if (hist.totalDaysWithLogs > 0 && hist.totalDaysWithLogs <= 5) {
      histParts.push(
        `(Sparse logging notice: User has logged ${hist.totalDaysWithLogs} of the past ${hist.periodDays} days. Acknowledge data limits naturally if asked.)`,
      );
    }

    // Symptom history
    if (!plan || plan.includeHistoricalSymptoms) {
      if (hist.symptoms && hist.symptoms.frequent.length > 0) {
        if (plan?.specificSymptomFilter && plan.specificSymptomFilter.length > 0) {
          // User asked about a specific symptom (e.g. "headache")
          for (const sName of plan.specificSymptomFilter) {
            const match = hist.symptoms.frequent.find(
              (f) => f.key.toLowerCase() === sName.toLowerCase(),
            );
            if (match) {
              histParts.push(
                `Recent ${match.label} Pattern: Logged on ${match.daysLogged} of ${hist.totalDaysWithLogs} recorded days (past ${hist.periodDays} days).`,
              );
            } else if (
              hasActiveThread &&
              actCtx?.topSymptom &&
              actCtx.topSymptom.toLowerCase() === sName.toLowerCase()
            ) {
              histParts.push(
                `Recent ${sName} Pattern: Established pattern for the ${actCtx.phase ?? "current"} phase in recorded check-in history.`,
              );
            } else {
              histParts.push(
                `Recent ${sName} Pattern: Not logged on any recorded days in the past ${hist.periodDays} days.`,
              );
            }
          }
        } else {
          const topSyms = hist.symptoms.frequent
            .slice(0, 4)
            .map((s) => `${s.label} (${s.daysLogged} ${s.daysLogged === 1 ? "day" : "days"})`);
          histParts.push(
            `Recent Symptoms (past ${hist.periodDays} days, ${hist.symptoms.loggedDays} days with symptoms): ${topSyms.join(", ")}.`,
          );
        }

        if (hist.symptoms.loggedDays === 1) {
          histParts.push(
            "(Note: Only 1 day with symptoms recorded. This is a single data point, NOT a trend or recurring pattern. Do not describe it as a recurring trend.)",
          );
        }
      } else {
        if (hasActiveThread && actCtx?.topSymptom) {
          histParts.push(
            `Recent ${actCtx.topSymptom} Pattern: Established pattern for the ${actCtx.phase ?? "current"} phase in recorded check-in history (past ${hist.periodDays} days has no additional unsegmented symptom entries).`,
          );
        } else {
          histParts.push(
            `Recent Symptoms: No symptoms have been logged in the past ${hist.periodDays} days. State this honestly if asked.`,
          );
        }
      }
    }

    // Mood history
    if (!plan || plan.includeHistoricalMood) {
      if (hist.mood && hist.mood.frequencies.length > 0) {
        const topMoods = hist.mood.frequencies
          .slice(0, 3)
          .map((m) => `${m.label} (${m.daysLogged} ${m.daysLogged === 1 ? "day" : "days"})`);
        const seq = hist.mood.recentSequence.slice(-5).join(" → ");
        let moodSummary = `Recent Moods (past ${hist.periodDays} days, ${hist.mood.loggedDays} days logged): Most frequent: ${topMoods.join(", ")}. Recent flow: ${seq}.`;
        if (
          hasActiveThread &&
          actCtx?.topMood &&
          !hist.mood.frequencies.some(
            (m) =>
              m.label.toLowerCase() === actCtx.topMood?.toLowerCase() ||
              m.key.toLowerCase() === actCtx.topMood?.toLowerCase(),
          )
        ) {
          moodSummary += ` (Active ${actCtx.phase ?? "phase"} pattern mood: ${actCtx.topMood} observed across check-in history).`;
        }
        histParts.push(moodSummary);

        if (hist.mood.loggedDays === 1) {
          histParts.push(
            "(Note: Only 1 day of mood recorded. This is a single data point, NOT a recurring trend. Do not describe it as a recurring mood or habit.)",
          );
        }
      } else {
        if (hasActiveThread && actCtx?.topMood) {
          histParts.push(
            `Recent Moods: ${actCtx.topMood} is established as an observed recurring mood for the ${actCtx.phase ?? "current"} phase in recorded check-in history (past ${hist.periodDays} days has no additional unsegmented mood entries).`,
          );
        } else {
          histParts.push(
            `Recent Moods: No moods have been logged in the past ${hist.periodDays} days. State this honestly if asked.`,
          );
        }
      }
    }

    // Hydration history
    if (!plan || plan.includeHistoricalHydration) {
      if (hist.hydration && hist.hydration.loggedDays > 0) {
        const recentInfo =
          hist.hydration.recentLoggedDays > 0
            ? hist.hydration.recentLoggedDays === 1
              ? `Past 7 days: 1 day logged with ${hist.hydration.recentAverageGlasses ?? 0} glasses. (Note: Only 1 day logged this week. This is a single day's intake, NOT a weekly daily average. Unlogged days are unrecorded, NOT zero glasses.)`
              : `Past 7-day average: ${hist.hydration.recentAverageGlasses ?? 0} glasses/day across the ${hist.hydration.recentLoggedDays} days actually logged. (Unlogged days are unrecorded, NOT zero glasses.)`
            : "Past 7 days: No water intake logged in the past week.";

        histParts.push(
          `Recent Hydration: ${hist.hydration.loggedDays} of 30 days logged. 30-day average across logged days: ${hist.hydration.averageGlasses ?? 0} glasses/day. ${recentInfo} Streak: ${hist.hydration.streak} consecutive logged days with water.`,
        );
      } else {
        if (
          hasActiveThread &&
          actCtx?.topic === "hydration" &&
          context.today.hydration.hasLoggedToday
        ) {
          histParts.push(
            `Recent Hydration: Logged today (${context.today.hydration.glasses} glasses). Past ${hist.periodDays}-day daily logs are otherwise unrecorded.`,
          );
        } else {
          histParts.push(
            `Recent Hydration: No water intake has been logged in the past ${hist.periodDays} days.`,
          );
        }
      }
    }

    // Wellness / restful days history
    if (!plan || plan.includeHistoricalWellness) {
      if (hist.wellness) {
        histParts.push(
          `Recent Restful Days: ${hist.wellness.restfulDaysCount} restful days logged in the past month. Frequent self-care activities: ${hist.wellness.frequentActivities.slice(0, 3).join(", ") || "none logged"}.`,
        );
      } else {
        histParts.push(
          `Recent Wellness: No restful days or self-care activities recorded in the past ${hist.periodDays} days.`,
        );
      }
    }

    if (histParts.length > 0) {
      parts.push(`Recent Historical Patterns:\n${histParts.join("\n")}`);
    }
  }

  return parts.length > 0 ? parts.join("\n") : "No personal check-in data logged yet.";
}

/**
 * Generates lightweight, intent-aware response guidance for Bloom's system prompt.
 * Directs response tone, structure, and priorities without hardcoding canned replies.
 */
export function formatIntentGuidance(
  plan?: RelevantContextPlan,
  activeContext?: ActiveConversationContext | null,
): string {
  if (!plan?.intent) return "";

  const { primaryIntent, secondaryIntents, requiresSafetyPriority, isClarificationNeeded } =
    plan.intent;
  const guidanceRules: string[] = [];

  // Active conversational continuity guidance
  const actCtx = activeContext ?? plan.activeContext;
  if (actCtx && isContextActive(actCtx) && !plan.shiftedTopic) {
    guidanceRules.push(
      `- ACTIVE CONVERSATIONAL THREAD (${actCtx.topic?.toUpperCase() ?? "ACTIVE"}): The user is continuing an immediate conversation thread (${actCtx.topic ?? "conversation"}${actCtx.phase ? ` · ${actCtx.phase} phase` : ""}${actCtx.cycleDay ? ` · Day ${actCtx.cycleDay}` : ""}). Answer their direct question first. Connect to their rhythm naturally without restating cycle numbers or data summaries. If they share new details (like poor sleep, a busy day, or a specific sensation), focus primarily on the new detail rather than repeating previous advice.`,
    );

    if (actCtx.topic === "pattern") {
      const patternDesc =
        [actCtx.topMood, actCtx.topSymptom].filter(Boolean).join(" and ") || "this pattern";
      guidanceRules.push(
        `- ACTIVE PATTERN CONTEXT (AUTHORITATIVE): The user is exploring their observed ${actCtx.phase ? `${actCtx.phase} phase ` : ""}pattern (${patternDesc}). The active handoff is authoritative for this thread. Discuss why this rhythm or sensation often arises in this phase with gentle, supportive, tentative language. You MUST NOT contradict the active handoff by claiming that ${patternDesc} has no entries, is missing, or is unlogged in broader 30-day logs. Focus directly on exploring this phase rhythm with them.`,
      );
    }

    if (actCtx.topic === "symptom" && actCtx.topSymptom) {
      guidanceRules.push(
        `- ACTIVE SYMPTOM CONTEXT: The user recently logged or asked about '${actCtx.topSymptom}'. Follow-up questions and pronouns ('this', 'that', 'it', 'these') refer directly to this sensation. Offer gentle, practical comfort and soothing ways to support ${actCtx.topSymptom} without clinical diagnosis.`,
      );
    }

    if (actCtx.topic === "mood" && actCtx.topMood) {
      guidanceRules.push(
        `- ACTIVE MOOD CONTEXT: The user recently logged or asked about feeling '${actCtx.topMood}'. Follow-up questions ('why am I feeling this way', 'this feeling', 'why') refer to this emotional state. Hold compassionate space and offer reflective comfort without assuming pathology.`,
      );
    }

    if (actCtx.topic === "hydration") {
      guidanceRules.push(
        "- ACTIVE HYDRATION CONTEXT: The user is following up on their hydration check-in. Use their updated today's water count from check-in data to answer their question directly.",
      );
    }

    if (actCtx.topic === "cycle") {
      guidanceRules.push(
        "- ACTIVE CYCLE CONTEXT: The user is asking about their cycle rhythm or history. Answer directly using their authoritative cycle data. Remember that configured typical period length is different from actual logged bleeding days. Never invent unrecorded dates.",
      );
    }
  }

  if (isClarificationNeeded) {
    guidanceRules.push(
      "- GENTLE CLARIFICATION NEEDED: The user's query refers to an experience without an obvious antecedent. Gently and warmly ask what specific sensation, feeling, or rhythm they are wondering about instead of guessing or assuming.",
    );
  }

  // Safety takes precedence over all other intents
  if (requiresSafetyPriority || primaryIntent === "medical_concern") {
    guidanceRules.push(
      "- MEDICAL CAUTION & SAFETY (TOP PRIORITY): The user has expressed severe symptoms, concerning indicators, or asked for a diagnosis. Prioritize safety guidance. You MUST NOT diagnose, infer a specific disease, or claim certainty about physiological causes. Gently and clearly encourage consulting a qualified healthcare professional or seeking emergency care if acute.",
    );
  } else {
    switch (primaryIntent) {
      case "emotional_support":
        guidanceRules.push(
          "- EMOTIONAL SUPPORT: Prioritize emotional acknowledgment and compassionate presence. Don't immediately turn the response into an action checklist or advice list. Don't force a closing question if a supportive statement is more comforting. If the user expresses an ambiguous feeling (e.g. 'Today feels strange', 'feeling off'), hold space for the ambiguity—do NOT declare that logged physical sensations or moods caused their feeling (use tentative 'may/could/might' if referencing context, never explain their inner state for them).",
        );
        break;
      case "factual_question":
        guidanceRules.push(
          "- FACTUAL QUESTION: Answer the user's question directly and clearly first. Do not bury the factual answer beneath lengthy poetic or emotional reassurance.",
        );
        break;
      case "practical_guidance":
        guidanceRules.push(
          "- PRACTICAL GUIDANCE: Offer a small number (2–3) of relevant, actionable, gentle options. Avoid repetitive generic advice (do not just say tea/blankets). Match suggestions to what they actually shared.",
        );
        break;
      case "reflection":
        guidanceRules.push(
          "- REFLECTION: Help the user explore meaning, patterns, or their thoughts without pretending to know their inner experience. Mirror their reflections with thoughtful curiosity.",
        );
        break;
      case "correction_or_pushback":
        guidanceRules.push(
          "- CORRECTION / PUSHBACK: The user is correcting a misunderstanding or rejecting a previous suggestion (e.g. they don't want to rest, or feel differently). Acknowledge their clarification gracefully and adapt immediately. Do not defend your previous response or push the unwanted advice again. Retain conversational context without repeating rejected suggestions.",
        );
        break;
      case "casual_conversation":
        guidanceRules.push(
          "- CASUAL CONVERSATION: Respond warmly, naturally, and simply (1–3 sentences). Do NOT inject cycle phase, logged symptoms, or personal health context unprompted.",
        );
        break;
      case "privacy_question":
        guidanceRules.push(
          "- PRIVACY BOUNDARY: Warmly and clearly reassure the user that their journal entries and personal notes are strictly private to them alone and never accessible to Bloom.",
        );
        break;
      case "cycle_question":
        if (
          actCtx &&
          isContextActive(actCtx) &&
          actCtx.topic === "cycle" &&
          actCtx.phase &&
          !plan.shiftedTopic
        ) {
          guidanceRules.push(
            `- CYCLE QUESTION: Ground your response in their active cycle context (${actCtx.cycleDay ? `Day ${actCtx.cycleDay}, ` : ""}${actCtx.phase} phase). Do not claim cycle data is unrecorded.`,
          );
        } else {
          guidanceRules.push(
            "- CYCLE QUESTION: Answer the user's cycle question directly and factually first using the provided cycle context. If cycle data is missing, clearly explain that none is recorded without guessing.",
          );
        }
        break;
      case "symptom_question":
        if (
          actCtx &&
          isContextActive(actCtx) &&
          actCtx.topic === "pattern" &&
          actCtx.topSymptom &&
          !plan.shiftedTopic
        ) {
          guidanceRules.push(
            `- SYMPTOM QUESTION: The user is asking about ${actCtx.topSymptom}, which is part of their active ${actCtx.phase ?? ""} phase pattern. Discuss why this sensation can return in this phase with gentle, tentative physiological insight. Do not claim it is unlogged or absent in broader logs.`,
          );
        } else {
          guidanceRules.push(
            "- SYMPTOM QUESTION: Answer directly regarding the queried symptom. Note logged frequency grounded in context without diagnosing or claiming hormonal causality.",
          );
        }
        break;
      case "mood_question":
        if (
          actCtx &&
          isContextActive(actCtx) &&
          actCtx.topic === "pattern" &&
          actCtx.topMood &&
          !plan.shiftedTopic
        ) {
          guidanceRules.push(
            `- MOOD QUESTION: The user is exploring ${actCtx.topMood}, observed in their active ${actCtx.phase ?? ""} phase pattern. Explore why this emotional rhythm arises in this phase with gentle insight without claiming it is unlogged in broader logs.`,
          );
        } else {
          guidanceRules.push(
            "- MOOD QUESTION: Address the user's inquiry about their recent moods or feelings directly, noting logged patterns honestly without over-interpreting.",
          );
        }
        break;
      case "hydration_question":
        guidanceRules.push(
          "- HYDRATION QUESTION: Share water intake honestly based only on actual logged days. Remember unlogged days are unrecorded, NOT zero glasses, and never communicate a misleading weekly average. STRICT WRITE SAFETY: You cannot write or log data. Do NOT say 'I've logged' or 'I added'. If the user mentions multiple glasses (e.g. 'I drank 5 glasses'), gently explain that you can add 1 glass at a time via check-in confirmation or they can update their count on the Home dashboard.",
        );
        break;
      case "wellness_question":
        guidanceRules.push(
          "- WELLNESS QUESTION: Reference restful days or self-care practices grounded strictly in logged data, without moralizing or lecturing.",
        );
        break;
      case "historical_pattern_question":
        if (actCtx && isContextActive(actCtx) && actCtx.topic === "pattern" && !plan.shiftedTopic) {
          guidanceRules.push(
            "- HISTORICAL PATTERNS: Ground your response in the active phase pattern context. The phase pattern identified in check-in history is authoritative for this thread. Explore this recurring phase rhythm thoughtfully and tentatively without claiming broader logs are missing or unrecorded.",
          );
        } else {
          guidanceRules.push(
            "- HISTORICAL PATTERNS: Communicate recorded trends accurately. If only 1 day is logged, state that it was logged once—do NOT describe it as a recurring trend or habit. Answer requested domains directly without appending unsolicited cycle analysis or generic rest advice.",
          );
        }
        break;
      case "clarification":
        guidanceRules.push(
          "- CLARIFICATION: Clarify your previous response gently and concisely, or if the user's question lacked an antecedent, gently ask what specific symptom or feeling they are wondering about without guessing.",
        );
        break;
    }
  }

  // Secondary intent considerations
  if (secondaryIntents.length > 0) {
    const secondaryGuidance: string[] = [];
    if (secondaryIntents.includes("cycle_question")) {
      secondaryGuidance.push("Address their cycle question alongside their emotional sharing.");
    }
    if (secondaryIntents.includes("hydration_question")) {
      secondaryGuidance.push("Also touch on their hydration question directly.");
    }
    if (secondaryIntents.includes("symptom_question")) {
      secondaryGuidance.push("Also address their symptom question directly.");
    }
    if (secondaryIntents.includes("mood_question")) {
      secondaryGuidance.push("Also address their mood inquiry directly.");
    }
    if (secondaryIntents.includes("practical_guidance")) {
      secondaryGuidance.push("Include gentle practical ideas.");
    }
    if (secondaryIntents.includes("historical_pattern_question")) {
      secondaryGuidance.push("Mention relevant historical frequency if logged.");
    }

    if (secondaryGuidance.length > 0) {
      guidanceRules.push(`- SECONDARY INQUIRIES: ${secondaryGuidance.join(" ")}`);
      guidanceRules.push(
        "- MULTI-DOMAIN RELEVANCE DISCIPLINE: Answer the requested domains directly and concisely. Do NOT inject unrelated cycle information, unrequested diagnostic theories, or generic wellness/rest advice (e.g., resting, tea, stepping away from screens) unless specifically asked for advice. Avoid repeating advice from earlier turns.",
      );
    }
  }

  if (guidanceRules.length === 0) return "";

  return `### Intent-Aware Response Guidance for this Turn
Primary Intent: ${primaryIntent}${secondaryIntents.length > 0 ? ` (Secondary: ${secondaryIntents.join(", ")})` : ""}
${guidanceRules.join("\n")}
`;
}

/**
 * Combines the core persona, current sanitized context, and intent-aware response guidance into the complete system instruction.
 */
export function buildBloomSystemPrompt(
  context: CompanionContext,
  plan?: RelevantContextPlan,
  activeContext?: ActiveConversationContext | null,
  readActionResult?: CompanionActionResult | null,
): string {
  const effectiveActiveContext = activeContext ?? plan?.activeContext ?? null;
  const contextSummary = formatContextForPrompt(context, plan, effectiveActiveContext);
  const intentGuidance = formatIntentGuidance(plan, effectiveActiveContext);

  let readActionGuidance = "";
  if (readActionResult && readActionResult.status === "success") {
    if (readActionResult.action === "get_cycle_predictions") {
      const pred = readActionResult.data as {
        subtype?: string;
        nextPeriodDate?: string | null;
        daysToNextPeriod?: number | null;
        fertileWindow?: { start: string; end: string } | null;
        ovulationDate?: string | null;
        hasCycleData?: boolean;
      };
      readActionGuidance = `
### Authoritative Read Action Grounding
The user requested an authorized read-only cycle prediction: get_cycle_predictions (subtype: ${pred?.subtype ?? "general"}).
Authoritative prediction data: ${JSON.stringify(pred)}
Instruction: Answer ONLY the prediction the user actually asked for (${pred?.subtype ?? "general"}).
Always use explicitly estimated language ("estimated", "predicted", "around") and never present predictions as guaranteed medical facts or diagnoses.
Do NOT dump other cycle prediction values unless directly asked.`;
    } else if (readActionResult.action === "get_recent_patterns") {
      const patterns = readActionResult.data as {
        subtype?: string;
        totalDaysWithLogs?: number;
        periodDays?: number;
        hasHistoricalData?: boolean;
        specificSymptom?: { key: string; label: string; daysLogged: number } | null;
        restfulDaysCount?: number;
        dominantMood?: { key: string; label: string; daysLogged: number } | null;
        topSymptoms?: Array<{ key: string; label: string; daysLogged: number }>;
        hydration?: { loggedDays: number; averageGlasses: number | null; streak: number } | null;
      };
      readActionGuidance = `
### Authoritative Read Action Grounding
The user requested an authorized read-only recent pattern summary: get_recent_patterns (subtype: ${patterns?.subtype ?? "general"}).
Authoritative pattern data: ${JSON.stringify(patterns)}
Instruction: Answer ONLY the specific pattern facet the user actually inquired about (${patterns?.subtype ?? "general"}).
Ground your response strictly in the provided frequencies and days logged.
Do NOT describe a single logged day as a trend, habit, or recurring pattern.
Remember: unlogged days are unrecorded, NOT zero consumption or absent experiences.
Do NOT dump unrelated historical statistics unless directly asked.`;
    } else if (readActionResult.action === "get_phase_patterns") {
      const phaseData = readActionResult.data as {
        resolvedPhase?: string | null;
        daysLogged?: number;
        hasData?: boolean;
        cardNote?: string;
        reflection?: string;
        gentleInsight?: string | null;
        topMoods?: string[];
        topSymptoms?: string[];
        topWellness?: string[];
      };
      readActionGuidance = `
### Authoritative Read Action Grounding
The user requested an authorized read-only phase pattern inquiry: get_phase_patterns (phase: ${phaseData?.resolvedPhase ?? "Current"}).
Authoritative phase pattern data: ${JSON.stringify(phaseData)}
Instruction: Ground your response strictly in the authoritative phase pattern data for ${phaseData?.resolvedPhase ?? "the current phase"}.
Acknowledge the number of logged days accurately (${phaseData?.daysLogged ?? 0} days).
If there is sparse or zero logging for this phase, state it gently and truthfully without inventing rhythms or feelings.
Do NOT invent unrecorded check-ins, medical claims, or unconfirmed symptoms.`;
    } else {
      readActionGuidance = `
### Authoritative Read Action Grounding
The user requested an authorized read-only action: ${readActionResult.action}.
Authoritative data: ${JSON.stringify(readActionResult.data)}
Instruction: Answer the user's inquiry directly, warmly, and truthfully in Bloom's voice using this exact data. Do not contradict it, do not guess, and do not invent unrecorded logs.`;
    }
  }

  return `${BLOOM_CORE_PERSONA}

### Current Context for this Conversation
${contextSummary}
${intentGuidance ? `\n${intentGuidance}` : ""}${readActionGuidance}
Remember:
- Sound like a real, thoughtful companion, not a scripted wellness quote generator.
- Answer direct questions directly first before offering emotional reflection.
- Vary your sentence structures, tone, and suggestions naturally across turns.
- Keep responses appropriately concise, and do not force a closing question on every turn.`;
}

/* ─── False-Success Safety Rule ────────────────────────────────────────── */

/**
 * Detects whether generated text contains first-person write completion claims.
 */
export const WRITE_SUCCESS_CLAIM_REGEX =
  /\b(?:i(?:'ve|\s+have|\s+had)?\s+(?:logged|added|recorded|tracked|saved|updated)|i(?:'ll|\s+will)\s+(?:log|add|record|track|save|update)\s+(?:that|it|this)|(?:logged|added|recorded|tracked|saved|updated)\s+(?:that|it|cramps|symptoms?|mood|\d+\s+glasses?|water)\s+for\s+you)\b/i;

/**
 * Enforces the Milestone 1J-D False-Success Safety Rule.
 *
 * Intercepts and sanitizes conversational text from Gemini so that no conversational
 * completion can ever claim that a write occurred without an authoritative executor success.
 */
export function sanitizeWriteSuccessClaims(reply: string, userMessage?: string): string {
  if (!WRITE_SUCCESS_CLAIM_REGEX.test(reply)) {
    return reply;
  }

  const msg = (userMessage || "").toLowerCase();

  // If user asked about or mentioned water / hydration:
  if (/\b(?:glasses?|water|drank|drink|hydration|cups?|bottles?)\b/i.test(msg)) {
    return "I can add one glass at a time through your check-in confirmation. If you'd like to log multiple glasses, you can also update your water total directly on your Home dashboard. 💧";
  }

  // If user issued a compound request:
  if (
    /\b(?:and|then|also)\b/i.test(msg) &&
    /\b(?:log|add|record|track|open|symptom|cramps|mood)\b/i.test(msg)
  ) {
    return "I take things one gentle step at a time. To update your check-in, you can use the action buttons when prompted or log directly on your Home dashboard. 🌸";
  }

  // If user mentioned symptoms or mood:
  if (/\b(?:cramps?|headache|bloating|anxious|fatigue|mood|symptoms?|feeling)\b/i.test(msg)) {
    return "To keep your check-in accurate, I only save entries when confirmed with an action button. You can also log this directly on your Home dashboard. 🌸";
  }

  // General honest fallback:
  return "To keep your check-in accurate, updates are only saved when confirmed through an action prompt or directly on your Home dashboard. 🌸";
}
