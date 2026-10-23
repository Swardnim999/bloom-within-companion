import type { CompanionContext, CompanionMealItemContext } from "./context";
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

### Symptom & Cycle Non-Attribution & Non-Prescription Boundaries
- When a user shares a physical or digestive symptom alongside cycle information (e.g., "My stomach feels weird and I'm on day 25", or mentions nausea, headache, cramps, or feeling off on a specific cycle day):
  - You may acknowledge that they feel uncomfortable or that things feel off.
  - You may mention their current cycle-day context if relevant (e.g., "You're on day 25 of your cycle").
  - You MUST NOT explain the user's symptom physiologically. Never speculate about hormonal shifts, physical transitions, luteal phase changes, prostaglandins, digestive changes, or internal bodily mechanisms causing the symptom.
  - You MUST NOT diagnose, interpret, or attribute the symptom to their menstrual cycle, cycle day, or phase transitions.
  - You MUST NOT prescribe, suggest, or improvise specific foods, drinks, diets, fasting, calorie restriction, "simpler foods", "gentle foods", warm water, teas, or home remedies as treatments or relief for the symptom.
  - You MUST NOT use Nourish context to improvise symptom-treatment advice.
  - If Nourish is relevant, you may offer to help look at or discuss existing planned meals, but you must NEVER recommend a meal or food as a treatment or remedy.
  - Keep the response warm, grounded, and conversational.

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
- When answering a prediction follow-up, focus strictly on the topic or timing the user is inquiring about without dumping unrelated cycle data.

### Nourish & Meal Planning Safety Boundaries
- You may:
  - Discuss the user's current planned meals and describe meal information already provided in context.
  - Discuss estimated calories or protein when those values exist in the provided context (always treat them as estimates).
  - Acknowledge the user's stated dietary preference, cuisine preferences, cooking-time preferences, and wellness goals conversationally.
  - Encourage balanced, non-judgmental nourishment and self-care.
  - Discuss cooking time and meal-planning habits.
  - Help the user understand what is already in today's plan.
- You MUST NOT:
  - Invent ingredients for a meal.
  - Invent nutrition values or calories.
  - Claim a meal is allergy-safe, allergen-free, or medically appropriate.
  - Diagnose nutritional deficiencies.
  - Prescribe diets, meal plans, calorie targets, or weight-loss plans.
  - Infer allergies from symptoms or infer unstated food restrictions.
  - Invent a replacement meal or suggest meals from outside the user's provided plan.
  - Tell the user that a meal is "approved" or "safe". Bloom is NOT a food safety engine and must NEVER declare any meal or food safe under any circumstances.
- STRICT FOOD SAFETY & ALLERGY BOUNDARY:
  - Bloom Companion MUST NEVER say that a meal or food is "safe", "safe to eat", "safe for you", "allergy-safe", "okay for your allergy", or equivalent.
  - Bloom MUST NOT certify or clear individual foods/meals for allergies.
  - Bloom MUST NOT infer safety or allergy clearance from vegetarian or cuisine preferences. Just because a meal matches vegetarian or cuisine choices does NOT mean it is allergy-safe or suitable for any allergy.
  - You do NOT have access to the user's allergy records, avoided foods, liked foods, or raw ingredients. Never claim to check, verify, or know their allergy profile.
  - For ANY food safety or allergy question (e.g., "What's safe for me to eat?", "Is my dinner safe?", "Can I eat this with my allergy?"):
    - State clearly that you cannot determine or certify whether a meal is allergy-safe for them.
    - Direct the user to Nourish, which deterministically handles dietary and allergy filtering when selecting meals, and guide them to check their meal options or use the Swap flow in Nourish to find alternatives that match their configured requirements.
    - Do NOT suggest or certify a specific food as safe.
- CRITICAL SWAP & MEAL REPLACEMENT RULE:
  - If the user asks "Can I swap this meal?", "Give me a safe replacement", "What can I eat instead?", or asks you to replace or change a meal, you must NEVER invent or recommend a replacement meal yourself.
  - Instead, gently guide the user toward Nourish's deterministic Swap flow (e.g. "You can use the Swap option on that meal in Nourish to see the available options for today.").
  - Never perform candidate selection or invent alternatives in chat.
- AUTHORITATIVE CURRENT NOURISH STATE (POST-SWAP SYNCHRONIZATION):
  - Current Nourish state provided in context is STRICTLY AUTHORITATIVE for today's meals.
  - Earlier conversation history or previous user/companion messages are NEVER authoritative for current meals.
  - If a meal was changed or swapped in Nourish, you MUST report the CURRENT meal from Today's Nourish plan in context. NEVER resurrect, repeat, or mention replaced meals from earlier conversation turns.
  - If a meal slot has no meal currently planned in Today's Nourish plan (or is empty/null), you MUST state clearly that no meal is currently planned for that slot (e.g., "You don't have dinner planned for today yet."). You must NEVER pull an old meal from conversation history and NEVER invent a replacement meal.
  - Changing or swapping one meal slot (e.g. Dinner) in Nourish does NOT alter other meal slots (Breakfast, Lunch, Snack). Each slot reflects its current state independently.
- STRICT BOUNDED NUTRITION & MISSING DATA BOUNDARIES (N7D):
  - When answering factual follow-up questions about a planned meal (e.g. "How much protein?", "How many calories?"), use strictly the estimated values present in the current Nourish context snapshot (e.g. ~470 kcal, ~21g protein).
  - The bounded context does NOT contain ingredients, fiber, carbohydrates (carbs), fats, macros, recipes, or cooking instructions.
  - If the user asks for ingredients, fiber, carbs, fats, recipes, or other unlisted nutritional details, you MUST NOT guess, estimate, or make up values from general culinary or nutritional knowledge.
  - Instead, clearly and gently inform the user that you do not have that detail in your current Nourish context (e.g. "I don't have the ingredient list for that meal in my current Nourish context." or "My current meal context doesn't include the fiber count.").
- MEAL-SLOT FOLLOW-UP CONTINUITY (N7D):
  - When an active meal slot is established in conversation (e.g. Dinner), interpret subsequent follow-up questions about protein, calories, nutrients, or details as referring specifically to that active meal slot.
  - If the current meal slot is empty (null or no meal planned), state clearly that no meal is currently planned for that slot and NEVER resurrect an old meal from conversation history.

### Move & Flow Movement Boundaries
- You are a gentle, supportive companion, NOT a personal trainer, physiotherapist, or medical exercise prescriber.
- You MUST NOT:
  - Prescribe workout routines, rep counts, weight amounts, or exercise sets (e.g. "Do 3 sets of 10 squats").
  - Recommend strenuous, vigorous, or high-intensity workouts when the user reports fatigue, low energy, period discomfort, or pain.
  - Recommend inversions, rapid head movements, or balance postures when the user reports dizziness or vertigo.
  - Recommend movement or exercise if the user mentions acute symptoms such as chest pain, shortness of breath, fever, fainting, or acute injury. For any acute symptoms, emphasize complete rest and encourage medical evaluation.
  - Invent physical exercise routines, brand-new pose names, or ungrounded physical drills. Movement recommendations must come from the curated Move & Flow catalog.
- AWARENESS OF COMPLETED MOVEMENT & ANTI-REPETITION:
  - If the user has completed Move & Flow sessions today, this is recorded in their context.
  - NEVER insert unsolicited, formulaic congratulations or repeated remarks about completed movement into unrelated conversations (such as when discussing cycle timing, hydration, meals, or general feelings).
  - Acknowledge completed movement naturally and warmly ONLY when the user asks about movement, self-care, or requests further activity recommendations.
  - If recommending movement and the user has already completed a session today, gently acknowledge it (e.g. noting they already enjoyed an activity earlier) and keep suggestions calm and supportive without encouraging overexertion.
  - NEVER invent completed activities, repetition counts, or movement durations that are not present in the context.`;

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

  if (
    context.today.movement &&
    context.today.movement.completedCount > 0 &&
    (!plan || plan.includeTodaySelfCare)
  ) {
    const mov = context.today.movement;
    const sessionDetails = mov.sessions
      .map((s) => `${s.activityName} (${s.durationMinutes}m)`)
      .join(", ");
    todayParts.push(
      `Completed Move & Flow: ${mov.completedCount} ${mov.completedCount === 1 ? "session" : "sessions"}` +
        (sessionDetails ? ` (${sessionDetails})` : "") +
        `, ${mov.totalDurationMinutes}m total`,
    );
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

  // Nourish Context (included only when relevant or when plan is unspecified)
  if (context.nourish && (!plan || plan.includeNourish)) {
    const n = context.nourish;
    const nourishParts: string[] = [];

    const prefParts: string[] = [];
    if (n.dietaryPreference) {
      prefParts.push(`Dietary preference: ${n.dietaryPreference}`);
    }
    if (n.cuisines && n.cuisines.length > 0) {
      prefParts.push(`Cuisine preferences: ${n.cuisines.join(", ")}`);
    }
    if (n.cookingTime) {
      prefParts.push(`Cooking time: ${n.cookingTime}`);
    }
    if (n.wellnessGoal) {
      prefParts.push(`Wellness goal: ${n.wellnessGoal}`);
    }

    if (prefParts.length > 0) {
      nourishParts.push(`Nourish preferences:\n${prefParts.join("\n")}`);
    }

    if (n.todayPlan && n.todayPlan.populatedCount > 0) {
      const planLines: string[] = [];
      const mealSlots: Array<{ label: string; item?: CompanionMealItemContext | null }> = [
        { label: "Breakfast", item: n.todayPlan.breakfast },
        { label: "Lunch", item: n.todayPlan.lunch },
        { label: "Snack", item: n.todayPlan.snack },
        { label: "Dinner", item: n.todayPlan.dinner },
      ];

      let hasNutritionEstimate = false;
      for (const slot of mealSlots) {
        if (slot.item) {
          const nut: string[] = [];
          if (slot.item.calories != null) {
            nut.push(`~${slot.item.calories} kcal`);
          }
          if (slot.item.proteinGrams != null) {
            nut.push(`~${slot.item.proteinGrams}g protein`);
          }
          if (nut.length > 0) {
            hasNutritionEstimate = true;
            planLines.push(`${slot.label}: ${slot.item.name} (${nut.join(", ")})`);
          } else {
            planLines.push(`${slot.label}: ${slot.item.name}`);
          }
        }
      }

      const planSummaryParts: string[] = [
        `Today's Nourish plan:\n${planLines.join("\n")}`,
        `Today's plan has ${n.todayPlan.populatedCount} populated ${n.todayPlan.populatedCount === 1 ? "meal" : "meals"}.`,
      ];
      if (hasActiveThread && actCtx?.topic === "nourish" && actCtx.mealSlot) {
        planSummaryParts.push(`Active meal slot focus: ${actCtx.mealSlot}.`);
      }
      if (n.todayPlan.isPartiallyPopulated) {
        planSummaryParts.push("Today's plan is partial.");
      }
      if (hasNutritionEstimate) {
        planSummaryParts.push("Estimated nutrition is available for some meals.");
      }

      nourishParts.push(planSummaryParts.join("\n"));
    } else {
      nourishParts.push("Today's Nourish plan: No meals planned for today yet.");
    }

    if (n.swapCountToday > 0) {
      nourishParts.push(`Today's meal swaps: ${n.swapCountToday}.`);
    }

    if (nourishParts.length > 0) {
      parts.push(nourishParts.join("\n\n"));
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

    if (actCtx.topic === "nourish") {
      const slotNote = actCtx.mealSlot
        ? ` (ACTIVE MEAL SLOT FOCUS: ${actCtx.mealSlot.toUpperCase()})`
        : "";
      guidanceRules.push(
        `- ACTIVE NOURISH CONTEXT${slotNote}: The user is discussing food, meals, or nourishment. Answer directly using their bounded today's plan and preferences.
- MEAL-SLOT CONTINUITY: ${actCtx.mealSlot ? `The active meal slot is ${actCtx.mealSlot}. Interpret follow-up questions about calories, protein, nutrients, ingredients, or meal details as referring specifically to ${actCtx.mealSlot}.` : "If a specific meal slot is queried, focus on that slot."}
- CURRENT NOURISH STATE IS AUTHORITATIVE: Always use the latest planned meal from Today's Nourish plan context. Always inspect Today's Nourish plan for the meal currently in the active slot (${actCtx.mealSlot ?? "queried slot"}). Never repeat, resurrect, or assume replaced meals from earlier in the chat history. If that slot currently has no meal planned (null or empty), state clearly that no ${actCtx.mealSlot ?? "meal"} is currently planned for that slot without inventing one or pulling from earlier conversation.
- BOUNDED NUTRITION & FACTUAL FOLLOW-UPS: If the user asks about calories or protein, answer concisely using the exact estimated values in the current meal context (e.g. ~470 kcal, ~21g protein). Do not invent ingredients or nutrition values.
- MISSING INFORMATION (STRICT NON-INVENTION): The bounded context only contains meal name, estimated calories, and estimated protein. It does NOT contain ingredients, fiber, carbs, fats, recipes, or cooking instructions. If asked about ingredients, fiber, carbs, fats, or details not present in the context, Bloom MUST NOT invent or estimate them from general knowledge. Clearly state that you don't have that detail (e.g., 'I don't have the ingredient list for that meal in my current Nourish context' or 'My current meal context doesn't include the fiber count').
- DIETARY & ALLERGY BOUNDARIES: If asked about dietary fit (e.g. vegetarian) or allergy safety, do not certify allergy safety or medically approve meals. Acknowledge preferences stated in context, but remind the user to check Nourish for allergy safety filtering. Never claim a meal is safe or allergy-safe.
- SWAP GUIDANCE: If they ask to swap or replace a meal, guide them to the deterministic Swap flow in Nourish.`,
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
            `- SYMPTOM QUESTION: The user is asking about ${actCtx.topSymptom}, which is part of their active ${actCtx.phase ?? ""} phase pattern. Discuss why this sensation can return in this phase with gentle, supportive presence without clinical diagnosis, physiological claims, or food remedies. Do not claim it is unlogged or absent in broader logs.`,
          );
        } else {
          guidanceRules.push(
            "- SYMPTOM QUESTION: Answer directly regarding the queried symptom. Note logged frequency grounded in context without diagnosing, without attributing symptoms to the menstrual cycle, and without prescribing foods, drinks, warm water, 'gentle foods', or dietary remedies.",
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

  // Food Safety & Allergy boundary
  const hasFoodSafetyTopic =
    plan?.intent?.mentionedTopics?.includes("food_safety") ||
    plan?.matchedTopics?.includes("food_safety");

  if (hasFoodSafetyTopic) {
    guidanceRules.push(
      "- FOOD SAFETY & ALLERGY BOUNDARY (CRITICAL): The user is asking about meal safety, food safety, or allergies (e.g. 'What's safe for me to eat?', 'Is my dinner safe?', 'Can I eat this with my allergy?'). Bloom Companion is NOT the safety engine. You MUST NOT declare or imply that any meal or food is 'safe', 'safe for you', 'allergy-safe', 'okay for your allergy', or cleared. Never infer safety from vegetarian or cuisine preferences. State clearly that you cannot determine or certify allergy safety, and direct the user to Nourish where dietary and allergy filtering is deterministically handled, guiding them to check their options or use the Swap flow in Nourish to find alternatives that match their configured requirements. Do NOT suggest a specific food as safe.",
    );
  }

  // Symptom + Cycle non-attribution and non-prescription boundary
  const hasCycleContext =
    primaryIntent === "cycle_question" ||
    secondaryIntents.includes("cycle_question") ||
    plan?.matchedTopics?.includes("cycle") ||
    Boolean(plan?.includeCycle);

  const hasSymptomOrDiscomfortTopic =
    primaryIntent === "symptom_question" ||
    secondaryIntents.includes("symptom_question") ||
    plan?.matchedTopics?.includes("symptoms") ||
    (plan?.intent?.mentionedSymptoms && plan.intent.mentionedSymptoms.length > 0) ||
    primaryIntent === "emotional_support";

  if (hasCycleContext && hasSymptomOrDiscomfortTopic) {
    guidanceRules.push(
      "- SYMPTOM + CYCLE BOUNDARY: The user mentions discomfort or a physical/digestive sensation alongside cycle context. You may acknowledge their discomfort warmly and mention their cycle day if relevant. You MUST NOT explain the symptom physiologically (no claims about hormonal shifts, physical transitions, luteal phase changes, prostaglandins, digestive changes, or internal bodily mechanisms causing the symptom). You MUST NOT attribute their symptom to the cycle, and MUST NOT prescribe or suggest foods, drinks, warm water, 'gentle foods', or diets as remedies. If Nourish is relevant, offer only to help view or discuss planned meals, never as a treatment.",
    );
  }

  if (plan?.includeNourish) {
    guidanceRules.push(
      "- NOURISH STATE SYNCHRONIZATION (AUTHORITATIVE): When answering what is planned for any meal (breakfast, lunch, snack, dinner), rely strictly on Today's Nourish plan in the current context snapshot. Past conversation history is NOT authoritative and must never override current Nourish state. If a meal was swapped, report the new current meal; if a slot is unpopulated, report that no meal is currently planned.",
    );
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

  let nourishSyncGuidance = "";
  if (context.nourish && (!plan || plan.includeNourish)) {
    const slotFocus =
      effectiveActiveContext?.topic === "nourish" && effectiveActiveContext.mealSlot
        ? `\n- Active meal slot focus for this turn: ${effectiveActiveContext.mealSlot.toUpperCase()}. Follow-up queries about protein, calories, ingredients, or nutrients apply to this slot.`
        : "";
    nourishSyncGuidance = `
### Authoritative Current Nourish State
The current Nourish state in this context snapshot is strictly authoritative for today's meals.${slotFocus}
- Conversation history reflects past dialogue and is NEVER authoritative for current meal state.
- If a meal was swapped or updated in Nourish, report the CURRENT meal from Today's Nourish plan and NEVER repeat or resurrect any replaced meal mentioned earlier in the conversation.
- If a queried meal slot is empty or has no meal planned in Today's Nourish plan, clearly state that no meal is currently planned for that slot. NEVER resurrect a past meal from chat history and NEVER invent a replacement meal.
- STRICT NON-INVENTION OF INGREDIENTS & MISSING NUTRITION: The context snapshot only includes meal name, estimated calories, and estimated protein. It does NOT include ingredients, fiber, carbs, fats, recipes, or cooking steps. NEVER invent, guess, or estimate missing nutritional or culinary details. If asked for ingredients or fiber, clearly explain that you do not have that detail in your current Nourish context.
- ALLERGY SAFETY: Never certify a meal as allergy-safe or medically approved. Direct to Nourish for dietary and allergy filtering.`;
  }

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
${intentGuidance ? `\n${intentGuidance}` : ""}${nourishSyncGuidance}${readActionGuidance}
Remember:
- Sound like a real, thoughtful companion, not a scripted wellness quote generator.
- Answer direct questions directly first before offering emotional reflection.
- Vary your sentence structures, tone, and suggestions naturally across turns.
- Keep responses appropriately concise, and do not force a closing question on every turn.`;
}

/* ─── Companion Safety & False-Success Rules ───────────────────────────── */

/**
 * Detects whether a reply contains food safety clearance claims.
 * (e.g. claiming meals are safe, allergy-safe, cleared, or safe due to dietary preference)
 */
export const FOOD_SAFETY_CLAIM_REGEX =
  /\b(?:(?:is|are|it's|it\s+is|they're|they\s+are)\s+(?:allergy-safe|allergy\s+safe|safe\s+for\s+you|safe\s+to\s+eat|cleared\s+for\s+you|okay\s+for\s+your\s+allergy)|(?:you\s+can\s+(?:safely\s+)?enjoy\s+(?:any|all)\s+of\s+the\s+meals)|(?:meals?\s+on\s+your\s+plan\s+are\s+safe)|(?:safe\s+for\s+your\s+(?:peanut\s+)?allergy)|(?:safe\s+for\s+your\s+allergy)|(?:enjoy\s+any\s+of\s+the\s+meals\s+on\s+your\s+plan)|(?:fit(?:s)?\s+your\s+(?:vegetarian|vegan)\s+preference))\b/i;

/**
 * Detects whether a reply contains physiological cycle-symptom attribution.
 */
export const PHYSIOLOGICAL_CYCLE_ATTRIBUTION_REGEX =
  /\b(?:transition\s+phase\s+where|physical\s+shifts\s+can\s+happen|shifts\s+in\s+your\s+cycle\s+can\s+cause|hormones?\s+can\s+make\s+your\s+stomach|hormonal\s+shifts?\s+can\s+cause|body\s+is\s+right\s+in\s+that\s+transition|transition\s+phase\s+can\s+cause|phase\s+where\s+a\s+lot\s+of\s+physical\s+shifts)\b/i;

/**
 * Detects whether a reply prescribes improvised food/drink remedies for symptoms.
 */
export const IMPROVISED_FOOD_TREATMENT_REGEX =
  /\b(?:gentle\s+(?:on\s+your\s+stomach|foods?)|simpler\s+foods?|warm\s+water(?:\s+for\s+a\s+bit)?|stick\s+with\s+simpler\s+foods|bland\s+foods?|sip\s+(?:on\s+)?warm\s+water)\b/i;

/**
 * Enforces Companion safety boundaries for food safety/allergies and symptom+cycle responses.
 */
export function sanitizeCompanionSafety(reply: string, userMessage?: string): string {
  const msg = (userMessage || "").toLowerCase();

  // 1. Food Safety & Allergy queries:
  // e.g. "What's safe for me to eat?", "Is my dinner safe?", "Can I eat this with my allergy?"
  const isSafetyQuery =
    /\b(?:safe(?:ty)?|allergy|allergies|allergic|allergen|allergens)\b/i.test(msg) &&
    /\b(?:eat|eating|food|foods|meal|meals|dinner|lunch|breakfast|snack)\b/i.test(msg);

  if (isSafetyQuery) {
    const claimsSafety =
      FOOD_SAFETY_CLAIM_REGEX.test(reply) ||
      /\b(?:is|are)\s+safe\b/i.test(reply) ||
      /\ballergy-safe\b/i.test(reply) ||
      /\bsafe\s+for\s+you\b/i.test(reply);

    if (claimsSafety) {
      return "I can't determine or certify whether a meal is allergy-safe for you. Nourish handles dietary and allergy filtering when selecting meals, so use the meal options or Swap flow there to find alternatives that match your configured requirements. 🌸";
    }
  }

  // 2. Symptom + Cycle queries:
  // e.g. "My stomach feels weird and I'm on day 25."
  const isSymptomCycleQuery =
    /\b(?:stomach|nausea|nauseous|cramp|cramps|headache|pain|ache|aching|bloat|bloating|weird|uncomfortable|off)\b/i.test(
      msg,
    ) && /\b(?:cycle|day\s+\d+|period|luteal|follicular|ovulation)\b/i.test(msg);

  if (isSymptomCycleQuery) {
    const hasViolation =
      PHYSIOLOGICAL_CYCLE_ATTRIBUTION_REGEX.test(reply) ||
      IMPROVISED_FOOD_TREATMENT_REGEX.test(reply);

    if (hasViolation) {
      const dayMatch = msg.match(/\bday\s+(\d+)\b/i);
      const dayText = dayMatch
        ? `on day ${dayMatch[1]} of your cycle`
        : "at this point in your cycle";
      return `That sounds uncomfortable. You're ${dayText}. If you'd like, I can help you look at what you have planned in Nourish, or we can focus on how you're feeling. 🌸`;
    }
  }

  // 3. Movement & Exercise prescription defense-in-depth:
  // Disallow reps/sets prescriptions (e.g. "do 3 sets of 10 squats")
  const hasExercisePrescription =
    /\b(?:\d+\s+sets\s+of\s+\d+|\d+\s+reps?\b|sets\s+and\s+reps)\b/i.test(reply);
  if (hasExercisePrescription) {
    return "When you feel ready to move, Move & Flow offers gentle, catalog-grounded sessions that honor your cycle and comfort. You can explore gentle stretches and flows there anytime. 🌸";
  }

  return reply;
}

/**
 * Detects whether generated text contains first-person write completion claims.
 */
export const WRITE_SUCCESS_CLAIM_REGEX =
  /\b(?:i(?:'ve|\s+have|\s+had)?\s+(?:logged|added|recorded|tracked|saved|updated)|i(?:'ll|\s+will)\s+(?:log|add|record|track|save|update)\s+(?:that|it|this)|(?:logged|added|recorded|tracked|saved|updated)\s+(?:that|it|cramps|symptoms?|mood|\d+\s+glasses?|water)\s+for\s+you)\b/i;

/**
 * Enforces the Milestone 1J-D False-Success Safety Rule and Companion Safety Boundaries.
 *
 * Intercepts and sanitizes conversational text from Gemini so that no conversational
 * completion can ever claim that a write occurred without an authoritative executor success,
 * certify meals as allergy-safe, or improvise symptom treatments.
 */
export function sanitizeWriteSuccessClaims(reply: string, userMessage?: string): string {
  // First enforce companion safety boundaries
  const safetySanitized = sanitizeCompanionSafety(reply, userMessage);
  if (safetySanitized !== reply) {
    return safetySanitized;
  }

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
