/**
 * Tests for Session-Scoped Ephemeral Companion Conversation Store
 *
 * Verifies:
 * 1. Initial empty state
 * 2. Adding and updating messages
 * 3. ActiveConversationContext management and turn limits
 * 4. Navigation & remount simulation (continuity across screen lifecycle)
 * 5. ActiveContext persistence across remount
 * 6. Explicit clear conversation behavior
 * 7. Logout clears conversation store
 * 8. Surface & ambient handoff integration
 * 9. Privacy invariants (in-memory only, zero localStorage/sessionStorage, zero DB)
 */

import { describe, it, expect, beforeEach } from "bun:test";
import {
  getConversationState,
  getConversationMessages,
  getActiveConversationContext,
  setConversationMessages,
  setActiveConversationContext,
  addConversationMessage,
  updateConversationMessage,
  clearConversationStore,
  subscribeConversationStore,
  getConversationGeneration,
  type ChatMessage,
} from "./conversation-store";
import {
  advanceActiveContextTurns,
  createActiveContextFromHandoff,
  mergeActiveContextWithHandoff,
  validateActiveConversationContext,
  type ActiveConversationContext,
} from "./conversation-context";
import {
  setCompanionHandoff,
  consumeCompanionHandoff,
  getCompanionHandoffOpening,
  clearCompanionHandoff,
} from "./ambient-handoff";

describe("Companion Conversation Store & Continuity", () => {
  beforeEach(() => {
    clearConversationStore();
    clearCompanionHandoff();
  });

  /* ── 1. Initial State ── */
  describe("1. Initial Empty State", () => {
    it("initializes with empty messages array and null activeContext", () => {
      const state = getConversationState();
      expect(state.messages).toEqual([]);
      expect(state.activeContext).toBeNull();
      expect(getConversationMessages()).toEqual([]);
      expect(getActiveConversationContext()).toBeNull();
    });
  });

  /* ── 2. Adding and Updating Messages ── */
  describe("2. Message Management", () => {
    it("appends user and companion messages in sequence", () => {
      const userMsg: ChatMessage = {
        id: "user-1",
        sender: "user",
        text: "I am feeling a little tired today.",
        timestamp: "10:30 AM",
      };

      addConversationMessage(userMsg);
      expect(getConversationMessages().length).toBe(1);
      expect(getConversationMessages()[0].text).toBe("I am feeling a little tired today.");

      const companionMsg: ChatMessage = {
        id: "comp-1",
        sender: "companion",
        text: "I hear you. Want to take a quiet breath together?",
        timestamp: "10:31 AM",
      };

      addConversationMessage(companionMsg);
      const messages = getConversationMessages();
      expect(messages.length).toBe(2);
      expect(messages[0].id).toBe("user-1");
      expect(messages[1].id).toBe("comp-1");
    });

    it("supports functional updater for setConversationMessages", () => {
      const msg1: ChatMessage = { id: "m1", sender: "user", text: "Hello", timestamp: "10:00 AM" };
      setConversationMessages([msg1]);

      setConversationMessages((prev) => [
        ...prev,
        { id: "m2", sender: "companion", text: "Hello there!", timestamp: "10:01 AM" },
      ]);

      const messages = getConversationMessages();
      expect(messages.length).toBe(2);
      expect(messages[1].text).toBe("Hello there!");
    });

    it("updates a specific message by ID without mutating other messages", () => {
      const msg: ChatMessage = {
        id: "proposal-1",
        sender: "companion",
        text: "Would you like me to log cramps to today's check-in?",
        timestamp: "10:05 AM",
        writeProposal: {
          proposal: {
            action: "log_today_symptom",
            requiresConfirmation: true,
            payload: { symptom: "cramps" },
          },
          question: "Would you like me to log cramps?",
          confirmLabel: "Log cramps",
          declineLabel: "No thanks",
          status: "pending",
        },
      };

      addConversationMessage(msg);
      expect(getConversationMessages()[0].writeProposal?.status).toBe("pending");

      updateConversationMessage("proposal-1", (m) => ({
        ...m,
        writeProposal: m.writeProposal ? { ...m.writeProposal, status: "confirmed" } : undefined,
      }));

      const updated = getConversationMessages()[0];
      expect(updated.writeProposal?.status).toBe("confirmed");
    });
  });

  /* ── 3. Active Conversation Context Management ── */
  describe("3. Active Conversation Context", () => {
    it("stores and updates ActiveConversationContext", () => {
      const activeCtx: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "follicular",
        cycleDay: 7,
        activeForTurns: 0,
      };

      setActiveConversationContext(activeCtx);
      expect(getActiveConversationContext()).toEqual(activeCtx);
    });

    it("preserves bounded 3-turn advancement behavior", () => {
      const initialCtx: ActiveConversationContext = {
        source: "companion_action",
        surface: null,
        topic: "symptom",
        topSymptom: "headache",
        activeForTurns: 0,
      };

      setActiveConversationContext(initialCtx);
      expect(getActiveConversationContext()?.activeForTurns).toBe(0);

      // Turn 1
      setActiveConversationContext((prev) => advanceActiveContextTurns(prev));
      expect(getActiveConversationContext()?.activeForTurns).toBe(1);

      // Turn 2
      setActiveConversationContext((prev) => advanceActiveContextTurns(prev));
      expect(getActiveConversationContext()?.activeForTurns).toBe(2);

      // Turn 3 (reaches max, expires to null)
      setActiveConversationContext((prev) => advanceActiveContextTurns(prev));
      expect(getActiveConversationContext()).toBeNull();
    });
  });

  /* ── 4. Navigation & Remount Simulation ── */
  describe("4. Navigation & Remount Simulation", () => {
    it("preserves conversation messages across component unmount and remount", () => {
      // 1. Initial mount of CompanionScreen
      let receivedUpdates = 0;
      const unsubscribe1 = subscribeConversationStore(() => {
        receivedUpdates++;
      });

      // User and Bloom have a 2-turn dialogue
      addConversationMessage({
        id: "u1",
        sender: "user",
        text: "What phase of my cycle am I in?",
        timestamp: "9:00 AM",
      });
      addConversationMessage({
        id: "c1",
        sender: "companion",
        text: "You are in your follicular phase, day 9. 🌸",
        timestamp: "9:01 AM",
      });
      setActiveConversationContext({
        source: "companion_action",
        surface: "cycle",
        topic: "cycle",
        phase: "follicular",
        cycleDay: 9,
        activeForTurns: 0,
      });

      expect(getConversationMessages().length).toBe(2);
      expect(getActiveConversationContext()?.topic).toBe("cycle");
      expect(receivedUpdates > 0).toBe(true);

      // 2. User navigates away to /cycle or /dashboard -> CompanionScreen UNMOUNTS
      unsubscribe1();

      // 3. User navigates back to /companion -> CompanionScreen REMOUNTS
      const remountListener = subscribeConversationStore(() => {});
      const remountedState = getConversationState();

      // VERIFY: The entire conversation and activeContext survived the remount
      expect(remountedState.messages.length).toBe(2);
      expect(remountedState.messages[0].text).toBe("What phase of my cycle am I in?");
      expect(remountedState.messages[1].text).toBe("You are in your follicular phase, day 9. 🌸");
      expect(remountedState.activeContext?.phase).toBe("follicular");
      expect(remountedState.activeContext?.cycleDay).toBe(9);

      remountListener();
    });

    it("allows conversation to continue seamlessly after remounting", () => {
      // Step 1: Prior conversation before navigation
      addConversationMessage({
        id: "u1",
        sender: "user",
        text: "First message",
        timestamp: "1:00 PM",
      });
      addConversationMessage({
        id: "c1",
        sender: "companion",
        text: "First reply",
        timestamp: "1:01 PM",
      });

      // Step 2: Remounted screen sends follow-up
      addConversationMessage({
        id: "u2",
        sender: "user",
        text: "Second message",
        timestamp: "1:05 PM",
      });
      addConversationMessage({
        id: "c2",
        sender: "companion",
        text: "Second reply",
        timestamp: "1:06 PM",
      });

      const messages = getConversationMessages();
      expect(messages.length).toBe(4);
      expect(messages.map((m) => m.text)).toEqual([
        "First message",
        "First reply",
        "Second message",
        "Second reply",
      ]);
    });
  });

  /* ── 5. Clear Conversation ── */
  describe("5. Clear Conversation", () => {
    it("resets both messages and activeContext to initial empty state", () => {
      addConversationMessage({
        id: "m1",
        sender: "user",
        text: "Message to clear",
        timestamp: "10:00 AM",
      });
      setActiveConversationContext({
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 1,
      });

      expect(getConversationMessages().length).toBe(1);
      expect(getActiveConversationContext()).not.toBeNull();

      clearConversationStore();

      expect(getConversationMessages()).toEqual([]);
      expect(getActiveConversationContext()).toBeNull();
    });
  });

  /* ── 6. Logout Integration ── */
  describe("6. Logout Behavior", () => {
    it("clears conversation store when user logs out", () => {
      addConversationMessage({
        id: "m1",
        sender: "user",
        text: "Private question",
        timestamp: "11:00 AM",
      });
      setActiveConversationContext({
        source: "ambient_bloom",
        surface: "ambient_bloom",
        topic: "reflection",
        activeForTurns: 0,
      });

      // Simulate sign-out wipe (invoked in settings onLogOut and __root auth state change)
      clearConversationStore();

      expect(getConversationMessages().length).toBe(0);
      expect(getActiveConversationContext()).toBeNull();
    });
  });

  /* ── 7. Surface & Ambient Handoff Integration (Continuity Fixes) ── */
  describe("7. Surface & Ambient Handoff Integration", () => {
    /**
     * Simulates CompanionScreen mounting lifecycle when consuming handoffs:
     * matches the exact logic in src/routes/_authenticated/companion.tsx.
     */
    function simulateCompanionMount() {
      const handoff = consumeCompanionHandoff();
      if (handoff) {
        setActiveConversationContext((prev) => mergeActiveContextWithHandoff(prev, handoff));
        const opening = getCompanionHandoffOpening(handoff);
        if (opening) {
          const openingMessage: ChatMessage = {
            id: `handoff-opening-${Date.now()}`,
            sender: "companion",
            text: opening,
            timestamp: "12:00 PM",
          };
          setConversationMessages((prev) =>
            prev.length === 0 ? [openingMessage] : [...prev, openingMessage],
          );
        }
      }
    }

    it("1. Empty Companion + surface handoff -> opening message becomes the initial message", () => {
      // User is on Cycle screen and taps "Explore this phase with Bloom"
      setCompanionHandoff({
        source: "surface",
        surface: "cycle",
        phase: "Follicular",
        cycleDay: 8,
      });

      // User enters empty Companion screen
      expect(getConversationMessages()).toEqual([]);
      simulateCompanionMount();

      const messages = getConversationMessages();
      const activeCtx = getActiveConversationContext();

      // Opening message becomes the initial message
      expect(messages.length).toBe(1);
      expect(messages[0].sender).toBe("companion");
      expect(messages[0].text).toContain("follicular phase");
      expect(activeCtx).not.toBeNull();
      expect(activeCtx?.topic).toBe("cycle");
      expect(activeCtx?.phase).toBe("Follicular");
      expect(activeCtx?.cycleDay).toBe(8);
      expect(activeCtx?.activeForTurns).toBe(0);
    });

    it("2. Existing conversation + surface handoff -> existing messages remain, handoff opening is appended rather than replacing them", () => {
      // 1. Prior conversation exists in Companion
      addConversationMessage({
        id: "msg-1",
        sender: "user",
        text: "I've been feeling tired lately.",
        timestamp: "10:30 AM",
      });
      addConversationMessage({
        id: "msg-2",
        sender: "companion",
        text: "That sounds like a heavy day... I'm right here with you.",
        timestamp: "10:31 AM",
      });

      expect(getConversationMessages().length).toBe(2);

      // 2. User navigates to Cycle screen and taps "Explore this phase with Bloom"
      setCompanionHandoff({
        source: "surface",
        surface: "cycle",
        phase: "Luteal",
        cycleDay: 22,
      });

      // 3. User re-enters Companion screen
      simulateCompanionMount();

      const messages = getConversationMessages();
      const activeCtx = getActiveConversationContext();

      // Existing messages remain intact and handoff opening is appended
      expect(messages.length).toBe(3);
      expect(messages[0].text).toBe("I've been feeling tired lately.");
      expect(messages[1].text).toBe("That sounds like a heavy day... I'm right here with you.");
      expect(messages[2].sender).toBe("companion");
      expect(messages[2].text).toContain("luteal phase");

      // Active context merged properly
      expect(activeCtx?.topic).toBe("cycle");
      expect(activeCtx?.phase).toBe("Luteal");
      expect(activeCtx?.cycleDay).toBe(22);
      expect(activeCtx?.activeForTurns).toBe(0);
    });

    it("3. Existing conversation + multiple navigation cycles -> conversation remains intact", () => {
      // 1. Initial dialogue in Companion
      addConversationMessage({
        id: "u1",
        sender: "user",
        text: "Bloom, could you hold space for me?",
        timestamp: "9:00 AM",
      });
      addConversationMessage({
        id: "c1",
        sender: "companion",
        text: "Always. Take all the time you need. 🌸",
        timestamp: "9:01 AM",
      });
      setActiveConversationContext({
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Ovulatory",
        cycleDay: 14,
        activeForTurns: 1,
      });

      // 2. Multi-screen navigation journey:
      // Companion -> Dashboard (unmount)
      // Dashboard -> Cycle (no handoff triggered)
      // Cycle -> Journal (reading entries)
      // Journal -> Companion (remount with simulateCompanionMount)
      simulateCompanionMount();

      // Conversation must remain completely intact
      const messages = getConversationMessages();
      const activeCtx = getActiveConversationContext();

      expect(messages.length).toBe(2);
      expect(messages[0].text).toBe("Bloom, could you hold space for me?");
      expect(messages[1].text).toBe("Always. Take all the time you need. 🌸");
      expect(activeCtx?.phase).toBe("Ovulatory");
      expect(activeCtx?.activeForTurns).toBe(1);
    });

    it("4. Clear conversation -> messages and activeContext are reset", () => {
      addConversationMessage({
        id: "u1",
        sender: "user",
        text: "Something I want to let go of.",
        timestamp: "1:00 PM",
      });
      setActiveConversationContext({
        source: "emotional_patterns",
        surface: "emotional_patterns",
        topic: "pattern",
        activeForTurns: 1,
      });

      expect(getConversationMessages().length).toBe(1);
      expect(getActiveConversationContext()).not.toBeNull();

      // Trigger "Begin anew" / clear conversation
      clearConversationStore();

      expect(getConversationMessages()).toEqual([]);
      expect(getActiveConversationContext()).toBeNull();
    });

    it("5. Logout -> conversation state is cleared and not persisted", () => {
      addConversationMessage({
        id: "private-chat",
        sender: "user",
        text: "Personal emotional question before logging out",
        timestamp: "2:00 PM",
      });
      setActiveConversationContext({
        source: "ambient_bloom",
        surface: "ambient_bloom",
        topic: "reflection",
        activeForTurns: 0,
      });

      // User signs out -> triggers clearConversationStore
      clearConversationStore();

      expect(getConversationMessages()).toEqual([]);
      expect(getActiveConversationContext()).toBeNull();
      expect(getConversationState().messages).toEqual([]);
      expect(getConversationState().activeContext).toBeNull();
    });

    it("6. Existing active-context turn limits remain unchanged (bounded by MAX_ACTIVE_TURNS = 3)", () => {
      const initialCtx: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 1,
        activeForTurns: 0,
      };

      setActiveConversationContext(initialCtx);

      // Turn 1
      setActiveConversationContext((prev) => advanceActiveContextTurns(prev));
      expect(getActiveConversationContext()?.activeForTurns).toBe(1);

      // Turn 2
      setActiveConversationContext((prev) => advanceActiveContextTurns(prev));
      expect(getActiveConversationContext()?.activeForTurns).toBe(2);

      // Turn 3 -> expires to null
      setActiveConversationContext((prev) => advanceActiveContextTurns(prev));
      expect(getActiveConversationContext()).toBeNull();
    });

    it("7. Existing privacy protections remain unchanged (no storage persistence, validation checks)", () => {
      addConversationMessage({
        id: "private-entry",
        sender: "user",
        text: "Private sensitive medical context",
        timestamp: "3:00 PM",
      });

      // Zero localStorage / sessionStorage keys
      if (typeof window !== "undefined" && window.localStorage) {
        expect(window.localStorage.getItem("bloom.companion.messages")).toBeNull();
        expect(window.localStorage.getItem("bloom.companion.conversation")).toBeNull();
      }
      if (typeof window !== "undefined" && window.sessionStorage) {
        expect(window.sessionStorage.getItem("bloom.companion.messages")).toBeNull();
      }

      // Rejects forbidden keys like notes or journalText
      const forbiddenContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        notes: "Confidential private notes",
      };
      expect(validateActiveConversationContext(forbiddenContext)).toBeNull();
    });

    it("8. Existing ambient handoff behavior remains functional on both empty and existing conversations", () => {
      // Case 8a: Empty Companion + ambient handoff
      setCompanionHandoff({
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 8,
      });

      simulateCompanionMount();

      expect(getConversationMessages().length).toBe(1);
      expect(getConversationMessages()[0].text).toContain("glasses");
      expect(getActiveConversationContext()?.topic).toBe("hydration");

      // Case 8b: Existing conversation + another ambient handoff
      setCompanionHandoff({
        source: "ambient_bloom",
        eventType: "mood_logged",
        mood: "tender",
      });

      simulateCompanionMount();

      // Appends without overwriting previous hydration message
      const messages = getConversationMessages();
      expect(messages.length).toBe(2);
      expect(messages[0].text).toContain("glasses");
      expect(messages[1].text).toContain("tender");
      expect(getActiveConversationContext()?.topic).toBe("mood");
      expect(getActiveConversationContext()?.topMood).toBe("tender");
    });
  });

  /* ── 8. Privacy Invariants ── */
  describe("8. Privacy Invariants", () => {
    it("never writes conversation messages to localStorage or sessionStorage", () => {
      addConversationMessage({
        id: "private-1",
        sender: "user",
        text: "Sensitive medical or emotional inquiry",
        timestamp: "3:00 PM",
      });

      if (typeof window !== "undefined" && window.localStorage) {
        expect(window.localStorage.getItem("bloom.companion.messages")).toBeNull();
        expect(window.localStorage.getItem("bloom.companion.conversation")).toBeNull();
      }
      if (typeof window !== "undefined" && window.sessionStorage) {
        expect(window.sessionStorage.getItem("bloom.companion.messages")).toBeNull();
      }
    });

    it("strictly preserves ActiveConversationContext privacy validations", () => {
      const dirtyContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        notes: "Forbidden private notes",
      };

      // Validating through conversation-context boundary rejects forbidden keys
      expect(validateActiveConversationContext(dirtyContext)).toBeNull();
    });
  });

  /* ── 9. In-Flight Request Generation & Logout Invalidation ── */
  describe("9. In-Flight Request Generation & Logout Invalidation", () => {
    it("increments conversationGeneration on clearConversationStore", () => {
      const gen1 = getConversationGeneration();
      clearConversationStore();
      const gen2 = getConversationGeneration();
      expect(gen2).toBe(gen1 + 1);
      clearConversationStore();
      const gen3 = getConversationGeneration();
      expect(gen3).toBe(gen2 + 1);
    });

    it("discards late in-flight response when logout occurred before response resolved", () => {
      // 1. User starts with initial message
      addConversationMessage({
        id: "msg-1",
        sender: "user",
        text: "Tell me about my day",
        timestamp: "12:00 PM",
      });

      // 2. Request captures generation at flight start
      const requestGen = getConversationGeneration();

      // 3. User logs out / conversation is cleared while request is still pending
      clearConversationStore();
      expect(getConversationMessages()).toEqual([]);

      // 4. Request finishes asynchronously and attempts to append assistant response
      const simulateLateResponse = (gen: number, reply: string) => {
        if (gen !== getConversationGeneration()) {
          // Discard!
          return false;
        }
        addConversationMessage({
          id: "msg-2",
          sender: "companion",
          text: reply,
          timestamp: "12:00 PM",
        });
        return true;
      };

      const applied = simulateLateResponse(requestGen, "Here is your reflection...");
      expect(applied).toBe(false);

      // Verify no assistant response was inserted into conversation state
      expect(getConversationMessages()).toEqual([]);

      // 5. Subsequent user/login session starts completely clean
      expect(getConversationState().messages.length).toBe(0);
      expect(getActiveConversationContext()).toBeNull();
    });

    it("applies assistant response normally when no logout occurred during flight", () => {
      const requestGen = getConversationGeneration();

      addConversationMessage({
        id: "msg-1",
        sender: "user",
        text: "Holding space",
        timestamp: "12:01 PM",
      });

      const simulateOnTimeResponse = (gen: number, reply: string) => {
        if (gen !== getConversationGeneration()) return false;
        addConversationMessage({
          id: "msg-2",
          sender: "companion",
          text: reply,
          timestamp: "12:01 PM",
        });
        return true;
      };

      const applied = simulateOnTimeResponse(requestGen, "I am here with you. 🌸");
      expect(applied).toBe(true);
      expect(getConversationMessages().length).toBe(2);
      expect(getConversationMessages()[1].text).toBe("I am here with you. 🌸");
    });
  });
});
