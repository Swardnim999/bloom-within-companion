import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { BottomNav } from "@/components/bottom-nav";
import { useAuthenticatedNav } from "@/components/navigation/AuthenticatedNavContext";
import {
  COMPANION_BREATHING_TIMING,
  FLUID_NAV_TIMING,
  ORGANIC_EASE,
  organicFadeUp,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";
import { CompanionBreathing } from "@/components/motion/CompanionBreathing";
import { motion } from "motion/react";
import {
  Sparkles,
  Flower2,
  Home,
  CalendarDays,
  BookHeart,
  User,
  ArrowUp,
  RotateCcw,
  Heart,
  Wind,
  Sun,
  Moon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProfile, displayName } from "@/lib/profile-store";
import { heroFor } from "@/lib/cycle";
import { useTodayMood } from "@/lib/mood-store";
import { sendCompanionMessage, authorizeCompanionWriteAction } from "@/lib/api/companion.functions";
import { readCurrentCompanionContext } from "@/lib/companion/client-context";
import {
  emitTelemetry,
  generateRequestId,
  classifyGeminiFailure,
  bucketCompanionLatency,
} from "@/lib/telemetry";
import { getCachedUserId } from "@/lib/session";
import type { CompanionHistoryMessage } from "@/lib/companion/provider";
import {
  consumeCompanionHandoff,
  getCompanionHandoffOpening,
} from "@/lib/companion/ambient-handoff";
import {
  createActiveContextFromHandoff,
  createActiveContextFromActionResult,
  mergeActiveContextWithHandoff,
  type ActiveConversationContext,
} from "@/lib/companion/conversation-context";
import {
  matchNavigationIntent,
  SCREEN_TO_ROUTE,
  getNavigationLabel,
  type CompanionAppRoute,
} from "@/lib/companion/navigation-actions";
import { type NourishHandoff, setNourishHandoff } from "@/lib/companion/nourish-handoff";
import { setMoveHandoff } from "@/lib/companion/move-handoff";
import { getActivityById } from "@/lib/move";
import { matchReadActionIntent } from "@/lib/companion/read-actions";
import { matchWriteActionIntent, getWriteConfirmationPrompt } from "@/lib/companion/write-actions";
import { executeCompanionWriteAction } from "@/lib/companion/write-action-executor";
import type { CompanionNavScreen, CompanionActionProposal } from "@/lib/companion/actions";
import {
  useCompanionConversation,
  getConversationGeneration,
  type ChatMessage,
} from "@/lib/companion/conversation-store";
import { CompanionMarkdown } from "@/components/companion-markdown";
import { CompanionMoveCard } from "@/components/companion-move-card";

export const Route = createFileRoute("/_authenticated/companion")({
  component: CompanionScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="companion" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — your gentle companion" },
      {
        name: "description",
        content:
          "A quiet emotional sanctuary. Bloom is here to listen, reflect, and hold space with you.",
      },
    ],
  }),
});

const fadeUp = organicFadeUp;

function formatTime(date: Date = new Date()) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function CompanionScreen() {
  const { hasPersistentNav, hasAmbientBackdrop } = useAuthenticatedNav();
  const prefersReducedMotion = useBloomReducedMotion();
  const navigate = useNavigate();
  const routeContext = Route.useRouteContext?.() as { userId?: string | null } | undefined;
  const userId = routeContext?.userId ?? getCachedUserId();
  const profile = useProfile();
  const [todayMood] = useTodayMood();
  const { messages, activeContext, setMessages, setActiveContext, clearConversation } =
    useCompanionConversation();
  const [pendingWriteProposal, setPendingWriteProposal] = useState<CompanionActionProposal | null>(
    null,
  );
  const isExecutingWriteRef = useRef(false);
  const isSendingRef = useRef(false);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isUserNearBottomRef = useRef(true);
  const pendingUserTurnScrollRef = useRef(false);

  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    setToday(new Date());

    // Milestone 1G, 1H & 1I: Consume ephemeral handoff if user arrived via Ambient Bloom or Surface CTA
    const handoff = consumeCompanionHandoff();
    if (handoff) {
      setActiveContext((prev) => mergeActiveContextWithHandoff(prev, handoff));
      const opening = getCompanionHandoffOpening(handoff);
      if (opening) {
        const openingMessage: ChatMessage = {
          id: `handoff-opening-${Date.now()}`,
          sender: "companion",
          text: opening,
          timestamp: formatTime(),
        };
        setMessages((prev) => (prev.length === 0 ? [openingMessage] : [...prev, openingMessage]));
      }
    }
  }, [setActiveContext, setMessages]);

  const name = displayName(profile, "love");
  const hours = today ? today.getHours() : 12;
  const greeting = hours < 12 ? "Good morning" : hours < 18 ? "Good afternoon" : "Good evening";

  const hero = heroFor(profile);
  const cycleInfoLabel = profile.lastPeriod
    ? `${hero.label} · Day ${profile.cycleDay}`
    : "A quiet moment for you";

  // Dynamic starter prompts tailored to the user's cycle context
  const starterPrompts = useMemo(() => {
    const prompts: { label: string; icon: typeof Heart; text: string }[] = [];

    if (hero.kind === "period") {
      prompts.push(
        {
          label: "Resting through today",
          icon: Moon,
          text: "My period is here today and I need a gentle moment of rest.",
        },
        {
          label: "Gentle comfort for cramps",
          icon: Heart,
          text: "What are some soft, gentle ways to care for my body right now?",
        },
      );
    } else if (hero.kind === "luteal") {
      prompts.push(
        {
          label: "Why is my energy slower?",
          icon: Wind,
          text: "I'm in my luteal phase and feeling my energy slow down. Is that normal?",
        },
        {
          label: "Hold space for my emotions",
          icon: Heart,
          text: "I'm feeling a little tender today and wanted a quiet place to reflect.",
        },
      );
    } else if (hero.kind === "ovulation" || hero.kind === "fertile") {
      prompts.push(
        {
          label: "My fertile window today",
          icon: Sun,
          text: "Can you share a little about where my body is in its cycle today?",
        },
        {
          label: "Embrace rising energy",
          icon: Sparkles,
          text: "I feel a lift in my energy today. How can I gently channel this?",
        },
      );
    } else {
      prompts.push(
        {
          label: "My cycle today",
          icon: Sparkles,
          text: "Where is my body in its rhythm today?",
        },
        {
          label: "Help me reflect",
          icon: Wind,
          text: "Help me take a deep breath and gently reflect on how I'm feeling.",
        },
      );
    }

    if (todayMood) {
      prompts.push({
        label: `Feeling ${todayMood.toLowerCase()}`,
        icon: Heart,
        text: `I checked in today feeling ${todayMood.toLowerCase()}. Help me unpack that gently.`,
      });
    } else {
      prompts.push({
        label: "Understand my mood",
        icon: Heart,
        text: "I want to understand what my emotions might be whispering to me today.",
      });
    }

    prompts.push({
      label: "Something gentle",
      icon: Flower2,
      text: "Share a soft reminder or gentle affirmation for my heart today.",
    });

    return prompts.slice(0, 4);
  }, [hero.kind, todayMood]);

  // Track whether the user is near the bottom so history reading is not interrupted
  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateNearBottom = () => {
      const doc = document.documentElement;
      const scrollHeight = doc?.scrollHeight ?? 0;
      const viewportBottom = (window.scrollY ?? 0) + (window.innerHeight ?? 0);
      isUserNearBottomRef.current = scrollHeight - viewportBottom <= 240;
    };
    updateNearBottom();
    window.addEventListener("scroll", updateNearBottom, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateNearBottom);
    };
  }, []);

  // Scroll to bottom when a pending turn starts (immediately) or when near bottom
  useEffect(() => {
    const forceScroll = pendingUserTurnScrollRef.current;
    if (forceScroll) {
      pendingUserTurnScrollRef.current = false;
    }
    if (!forceScroll && !isTyping && !isUserNearBottomRef.current) {
      return;
    }

    messagesEndRef.current?.scrollIntoView({
      behavior: isTyping || prefersReducedMotion ? "auto" : "smooth",
      block: "end",
    });
  }, [messages, isTyping, prefersReducedMotion]);

  const handleSend = async (userText: string) => {
    const trimmed = userText.trim();
    if (!trimmed || isSendingRef.current || isTyping) return;
    isSendingRef.current = true;
    const requestGen = getConversationGeneration();

    try {
      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        sender: "user",
        text: trimmed,
        timestamp: formatTime(),
      };

      pendingUserTurnScrollRef.current = true;
      setMessages((prev) => [...prev, userMessage]);
      setInput("");

      // Invariant 8: Do NOT treat conversational text as confirmation of a pending write proposal
      if (pendingWriteProposal) {
        const reminderMessage: ChatMessage = {
          id: `bloom-reminder-${Date.now()}`,
          sender: "companion",
          text: "Please use the confirmation button above if you'd like me to save that to today's check-in. 🌸",
          timestamp: formatTime(),
        };
        setMessages((prev) => [...prev, reminderMessage]);
        return;
      }

      // Milestone 1J-B: Safe Deterministic Navigation Matcher (ZERO Gemini calls)
      const navProposal = matchNavigationIntent(trimmed);
      if (navProposal && navProposal.action === "navigate_to_screen") {
        const targetScreen = navProposal.payload.screen;
        const targetRoute = SCREEN_TO_ROUTE[targetScreen];
        const targetLabel = getNavigationLabel(targetScreen);

        const companionMessage: ChatMessage = {
          id: `bloom-${Date.now()}`,
          sender: "companion",
          text: `Taking you to your ${targetLabel.toLowerCase()} now. 🌸`,
          timestamp: formatTime(),
          navAction: {
            screen: targetScreen,
            label: `Open ${targetLabel}`,
            route: targetRoute,
          },
        };

        setMessages((prev) => [...prev, companionMessage]);

        // Controlled client navigation via TanStack Router
        setTimeout(() => {
          navigate({ to: targetRoute });
        }, 400);
        return;
      }

      // Milestone 1J-C: Safe Deterministic Read Action Matcher (ZERO Gemini calls to classify)
      const readProposal = matchReadActionIntent(trimmed);

      // Milestone 1J-D: Safe Deterministic Write Action Matcher (ZERO Gemini calls to classify)
      // Evaluated only if message is NOT a navigation or read action (strict precedence)
      if (!readProposal) {
        const writeProposal = matchWriteActionIntent(trimmed);
        if (writeProposal) {
          const ui = getWriteConfirmationPrompt(writeProposal);
          setPendingWriteProposal(writeProposal);

          const companionMessage: ChatMessage = {
            id: `bloom-proposal-${Date.now()}`,
            sender: "companion",
            text: ui.question,
            timestamp: formatTime(),
            writeProposal: {
              proposal: writeProposal,
              question: ui.question,
              confirmLabel: ui.confirmLabel,
              declineLabel: ui.declineLabel,
              status: "pending",
            },
          };

          setMessages((prev) => [...prev, companionMessage]);
          return;
        }
      }

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "started",
        requestId,
      });

      setIsTyping(true);
      const turnStartTime = Date.now();

      try {
        const currentCtx = readCurrentCompanionContext({ userId });
        const recentHistory: CompanionHistoryMessage[] = messages.slice(-10).map((m) => ({
          role: m.sender === "companion" ? "companion" : "user",
          content: m.text,
        }));

        const response = await sendCompanionMessage({
          data: {
            requestId,
            message: trimmed,
            history: recentHistory,
            activeContext,
            actionProposal: readProposal,
            clientCheckIn: {
              clientDate: currentCtx.today.date,
              todayMood: currentCtx.today.mood?.key ?? null,
              todaySymptoms: currentCtx.today.symptoms.all,
              todayWaterGlasses: currentCtx.today.hydration.glasses,
              hydrationStreak: currentCtx.today.hydration.streak,
              hydrationWeeklyAverage: currentCtx.today.hydration.weeklyAverage,
              isRestfulDay: currentCtx.today.selfCare.isRestfulDay,
              restfulDaysCountPastMonth: currentCtx.patterns.restfulDaysCountPastMonth,
              onPeriod:
                currentCtx.cycle.phase === "period" || currentCtx.cycle.phase === "predicted",
              todayMovement: currentCtx.today.movement,
              movementHistory: currentCtx.movementHistory,
            },
            clientNourish: currentCtx.nourish ?? null,
          },
        });

        // Discard result if session/conversation was cleared/invalidated during flight
        if (requestGen !== getConversationGeneration()) {
          return;
        }

        if (response.activeContext !== undefined) {
          setActiveContext(response.activeContext);
        }

        const companionMessage: ChatMessage = {
          id: `bloom-${Date.now()}`,
          sender: "companion",
          text: response.reply,
          timestamp: formatTime(),
          nourishHandoff: response.nourishHandoff ?? undefined,
          moveRecommendations: response.moveRecommendations ?? undefined,
        };
        setMessages((prev) => [...prev, companionMessage]);
      } catch (err: unknown) {
        const durationMs = Date.now() - turnStartTime;
        const failureCategory = classifyGeminiFailure(err);
        const latencyBucket = bucketCompanionLatency(durationMs, failureCategory === "timeout");

        emitTelemetry({
          event: "companion_turn",
          status: "fallback",
          requestId,
          latencyBucket,
          failureCategory,
        });

        // Discard error fallback if session was cleared/invalidated during flight
        if (requestGen !== getConversationGeneration()) {
          return;
        }

        const fallbackMessage: ChatMessage = {
          id: `bloom-${Date.now()}`,
          sender: "companion",
          text: "I'm having a quiet moment and couldn't respond just now. Please try again. 🌸",
          timestamp: formatTime(),
        };
        setMessages((prev) => [...prev, fallbackMessage]);
      } finally {
        setIsTyping(false);
      }
    } finally {
      isSendingRef.current = false;
    }
  };

  const handleConfirmWrite = async (proposal: CompanionActionProposal, messageId: string) => {
    // Single-flight guard: prevent double-clicks
    if (isExecutingWriteRef.current) return;
    isExecutingWriteRef.current = true;
    const requestGen = getConversationGeneration();

    setPendingWriteProposal(null);
    pendingUserTurnScrollRef.current = true;
    setIsTyping(true);

    try {
      // 1. Server authorization boundary (verifies auth and closed proposal validity)
      const auth = await authorizeCompanionWriteAction({
        data: { proposal },
      });

      if (requestGen !== getConversationGeneration()) return;

      if (!auth.authorized) {
        throw new Error(auth.error || "Write action not authorized.");
      }

      // 2. Canonical store mutation (single authoritative local-first write-through)
      const executionResult = await executeCompanionWriteAction(proposal);

      if (requestGen !== getConversationGeneration()) return;

      if (executionResult.status === "success") {
        // Milestone 1J-E: Seed active conversation context from confirmed write action
        const actionActiveContext = createActiveContextFromActionResult(proposal, executionResult);
        if (actionActiveContext) {
          setActiveContext(actionActiveContext);
        }

        // Mark proposal as confirmed ONLY upon verified executor success
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId && m.writeProposal
              ? { ...m, writeProposal: { ...m.writeProposal, status: "confirmed" } }
              : m,
          ),
        );

        const confirmMessage: ChatMessage = {
          id: `bloom-confirm-${Date.now()}`,
          sender: "companion",
          text: executionResult.message,
          timestamp: formatTime(),
        };
        setMessages((prev) => [...prev, confirmMessage]);
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId && m.writeProposal
              ? { ...m, writeProposal: { ...m.writeProposal, status: "declined" } }
              : m,
          ),
        );

        const errorText =
          executionResult.status === "error"
            ? executionResult.error
            : executionResult.reason || "Action was cancelled.";
        const errorMessage: ChatMessage = {
          id: `bloom-error-${Date.now()}`,
          sender: "companion",
          text: errorText,
          timestamp: formatTime(),
        };
        setMessages((prev) => [...prev, errorMessage]);
      }
    } catch {
      if (requestGen !== getConversationGeneration()) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.writeProposal
            ? { ...m, writeProposal: { ...m.writeProposal, status: "declined" } }
            : m,
        ),
      );

      const fallbackErrorMessage: ChatMessage = {
        id: `bloom-error-${Date.now()}`,
        sender: "companion",
        text: "I couldn't save that just now. Your check-in hasn't been changed. 🌸",
        timestamp: formatTime(),
      };
      setMessages((prev) => [...prev, fallbackErrorMessage]);
    } finally {
      setIsTyping(false);
      isExecutingWriteRef.current = false;
    }
  };

  const handleDeclineWrite = (messageId: string) => {
    setPendingWriteProposal(null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.writeProposal
          ? { ...m, writeProposal: { ...m.writeProposal, status: "declined" } }
          : m,
      ),
    );

    const declineNotice: ChatMessage = {
      id: `bloom-decline-${Date.now()}`,
      sender: "companion",
      text: "No changes made. I'm right here whenever you need me. 🌸",
      timestamp: formatTime(),
    };
    setMessages((prev) => [...prev, declineNotice]);
  };

  const handleNourishHandoff = (handoff: NourishHandoff) => {
    setNourishHandoff(handoff);
    navigate({ to: "/nourish" });
  };

  const handleOpenMoveActivity = (activityId: string) => {
    if (!activityId || typeof activityId !== "string") return;
    const resolved = getActivityById(activityId);
    if (!resolved) return;

    setMoveHandoff({ action: "open_activity", activityId: resolved.id });
    navigate({
      to: "/move",
      search: { activityId: resolved.id },
    });
  };

  const handleClearConversation = () => {
    clearConversation();
    setIsTyping(false);
    setInput("");
    setPendingWriteProposal(null);
    isExecutingWriteRef.current = false;
  };

  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* Ambient glowing backdrop (standalone fallback when persistent backdrop is inactive) */}
      {!hasAmbientBackdrop && (
        <>
          <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
          <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
          <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />
        </>
      )}

      {/* Main container */}
      <main className="relative mx-auto flex w-full max-w-md flex-col px-5 pt-6 pb-[calc(11.5rem+env(safe-area-inset-bottom,0px))]">
        {messages.length === 0 ? (
          /* Empty / Welcome State - Tight vertical hierarchy */
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: FLUID_NAV_TIMING.contentDuration, ease: ORGANIC_EASE }
            }
            className="flex flex-col items-center text-center"
          >
            {/* 1. Cycle badge */}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-medium text-primary dark:bg-primary/20">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {cycleInfoLabel}
            </span>

            {/* 2. Greeting */}
            <h1 className="mt-2 font-display text-2xl font-medium tracking-tight text-foreground">
              {greeting}, {name} ✿
            </h1>

            {/* 3. Bloom emblem */}
            <motion.div
              animate={prefersReducedMotion ? undefined : { scale: [1, 1.04, 1] }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 5, repeat: Infinity, ease: "easeInOut" }
              }
              className="bg-gradient-hero shadow-glow relative mt-4 flex h-16 w-16 items-center justify-center rounded-full"
            >
              <div className="absolute inset-1.5 rounded-full border border-white/30" />
              <Flower2 className="h-7 w-7 text-primary-foreground" strokeWidth={1.4} />
            </motion.div>

            {/* 4. "I'm here with you." */}
            <h2 className="mt-3.5 font-display text-xl sm:text-2xl font-medium tracking-tight text-foreground">
              I'm here with you. 🌸
            </h2>

            {/* 5. Supporting sentence */}
            <p className="mt-1.5 max-w-[280px] text-xs leading-relaxed text-muted-foreground">
              Tell me what's on your mind, or choose something gentle below.
            </p>

            {/* 6. Gentle Invitations - Substantial, tactile Bloom glass cards */}
            <div className="mt-5 w-full space-y-2">
              <p className="px-1 text-left text-[11px] font-medium uppercase tracking-[0.2em] text-muted-foreground/75">
                Gentle invitations
              </p>
              <div className="grid grid-cols-1 gap-2">
                {starterPrompts.map((prompt, i) => {
                  const Icon = prompt.icon;
                  return (
                    <motion.button
                      key={prompt.label}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { delay: 0.05 * i, duration: 0.35 }
                      }
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                      onClick={() => handleSend(prompt.text)}
                      className="glass shadow-soft flex items-center justify-between rounded-2xl px-4 py-3 text-left transition-all hover:bg-white/60 dark:hover:bg-white/10 active:scale-[0.99]"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blush/80 to-lavender/80 text-primary shadow-xs">
                          <Icon className="h-4 w-4" strokeWidth={1.75} />
                        </div>
                        <span className="text-[13px] font-medium text-foreground/90">
                          {prompt.label}
                        </span>
                      </div>
                      <Sparkles className="h-3.5 w-3.5 text-muted-foreground/45" />
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        ) : (
          /* Active Conversation View */
          <div className="space-y-4">
            {/* Header when conversation is active */}
            <div className="flex items-center justify-between pb-1">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary dark:bg-primary/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  {cycleInfoLabel}
                </span>
                <h1 className="mt-1 font-display text-xl font-medium tracking-tight text-foreground">
                  Bloom Companion ✿
                </h1>
              </div>

              <button
                onClick={handleClearConversation}
                className="glass shadow-soft flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground active:scale-95"
                aria-label="Begin anew"
                title="Begin anew"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>

            {/* Message list */}
            <div className="space-y-3.5 pt-1">
              {messages.map((msg) => {
                const isUser = msg.sender === "user";
                return (
                  <motion.div
                    key={msg.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6, scale: 0.99 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : {
                            duration: COMPANION_BREATHING_TIMING.responseSettleDuration,
                            ease: ORGANIC_EASE,
                          }
                    }
                    className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`relative max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-relaxed ${
                        isUser
                          ? "rounded-tr-xs bg-gradient-hero text-primary-foreground shadow-float"
                          : "glass rounded-tl-xs text-foreground shadow-soft"
                      }`}
                    >
                      {!isUser && (
                        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-primary">
                          <Flower2 className="h-3 w-3" strokeWidth={1.5} />
                          <span>Bloom Companion</span>
                        </div>
                      )}
                      {isUser ? (
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      ) : (
                        <CompanionMarkdown text={msg.text} />
                      )}
                      {msg.navAction && (
                        <div className="mt-2.5">
                          <button
                            type="button"
                            onClick={() => navigate({ to: msg.navAction!.route })}
                            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-hero px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-soft transition active:scale-95"
                          >
                            <span>{msg.navAction.label}</span>
                            <span aria-hidden="true">→</span>
                          </button>
                        </div>
                      )}
                      {msg.nourishHandoff && (
                        <div className="mt-2.5">
                          <button
                            type="button"
                            onClick={() => handleNourishHandoff(msg.nourishHandoff!)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-hero px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-soft transition hover:opacity-95 active:scale-95"
                            aria-label={`Swap ${msg.nourishHandoff.mealType}`}
                          >
                            <span>Swap {msg.nourishHandoff.mealType}</span>
                            <span aria-hidden="true">→</span>
                          </button>
                        </div>
                      )}
                      {msg.moveRecommendations && msg.moveRecommendations.length > 0 && (
                        <div className="mt-3 space-y-2.5">
                          {msg.moveRecommendations.map((rec) => (
                            <CompanionMoveCard
                              key={rec.id}
                              recommendation={rec}
                              onOpenActivity={handleOpenMoveActivity}
                            />
                          ))}
                        </div>
                      )}
                      {msg.writeProposal && (
                        <div className="mt-3">
                          {msg.writeProposal.status === "pending" ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleConfirmWrite(msg.writeProposal!.proposal, msg.id)
                                }
                                disabled={isTyping}
                                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-hero px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-soft transition active:scale-95 disabled:opacity-40"
                              >
                                <span>{msg.writeProposal.confirmLabel}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeclineWrite(msg.id)}
                                disabled={isTyping}
                                className="glass inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground active:scale-95 disabled:opacity-40"
                              >
                                <span>{msg.writeProposal.declineLabel}</span>
                              </button>
                            </div>
                          ) : msg.writeProposal.status === "confirmed" ? (
                            <span className="text-[11px] text-muted-foreground/75 italic">
                              ✓ {msg.writeProposal.confirmLabel} confirmed
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground/75 italic">
                              ✕ Cancelled
                            </span>
                          )}
                        </div>
                      )}
                      {msg.isPreview && (
                        <div className="mt-2.5 rounded-xl border border-primary/20 bg-primary/5 px-2.5 py-1 text-[10px] text-muted-foreground">
                          🌸{" "}
                          <span className="font-medium text-foreground/80">Bloom Companion:</span>{" "}
                          Connected to gentle AI intelligence layer.
                        </div>
                      )}
                    </div>
                    <span className="mt-1 px-1.5 text-[10px] text-muted-foreground/60">
                      {msg.timestamp}
                    </span>
                  </motion.div>
                );
              })}

              {/* Pending-response breathing foundation */}
              <CompanionBreathing active={isTyping} reducedMotion={prefersReducedMotion} />
              <div
                ref={messagesEndRef}
                className="h-4 scroll-mb-[calc(10.5rem+env(safe-area-inset-bottom,0px))]"
              />
            </div>
          </div>
        )}
      </main>

      {/* Floating Input Bar - Natural Bloom glass element above bottom nav */}
      <div className="fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))] z-20">
        <div className="mx-auto max-w-md px-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend(input);
            }}
            className="glass shadow-float flex items-center gap-2 rounded-full p-1.5 pl-4 backdrop-blur-xl"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Speak softly to Bloom..."
              disabled={isTyping}
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/60 outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || isTyping}
              aria-label="Send reflection"
              className="bg-gradient-hero shadow-soft flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary-foreground transition-all active:scale-95 disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
            </button>
          </form>
        </div>
      </div>

      {/* Standalone fallback BottomNav when rendered outside persistent AuthenticatedLayoutShell */}
      {!hasPersistentNav && <BottomNav />}
    </div>
  );
}
