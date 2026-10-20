/**
 * Ephemeral In-Memory Companion Conversation Store
 *
 * Lightweight, session-scoped conversational continuity store for Bloom Companion.
 * Holds active dialogue messages and ephemeral ActiveConversationContext across
 * client-side route navigation during the user's active session.
 *
 * CORE PRIVACY & ARCHITECTURAL INVARIANTS:
 * 1. IN-MEMORY ONLY: Never written to localStorage, sessionStorage, cookies, or Supabase.
 *    Discarded on browser tab close/refresh.
 * 2. ZERO DB PERSISTENCE: Raw conversation messages are never written to Postgres or Supabase.
 * 3. EXPLICIT WIPE ON LOGOUT: Cleared on user sign-out and session termination.
 * 4. USER RESETTABLE: Fully reset when the user taps "Clear conversation".
 * 5. PURE CONTINUITY: Preserves existing ActiveConversationContext limits (3 turns max)
 *    and strict allowlist privacy guards without creating a secondary memory system.
 */

import { useSyncExternalStore } from "react";
import type { ActiveConversationContext } from "./conversation-context";
import type { CompanionActionProposal, CompanionNavScreen } from "./actions";
import type { CompanionAppRoute } from "./navigation-actions";
import type { NourishHandoff } from "./nourish-handoff";
import type { RecommendedActivitySummary } from "@/lib/move";

export type ChatMessage = {
  id: string;
  sender: "user" | "companion";
  text: string;
  timestamp: string;
  isPreview?: boolean;
  navAction?: {
    screen: CompanionNavScreen;
    label: string;
    route: CompanionAppRoute;
  };
  writeProposal?: {
    proposal: CompanionActionProposal;
    question: string;
    confirmLabel: string;
    declineLabel: string;
    status: "pending" | "confirmed" | "declined";
  };
  nourishHandoff?: NourishHandoff;
  moveRecommendations?: RecommendedActivitySummary[];
};

export interface CompanionConversationState {
  messages: ChatMessage[];
  activeContext: ActiveConversationContext | null;
}

const INITIAL_STATE: CompanionConversationState = Object.freeze({
  messages: [],
  activeContext: null,
});

let conversationGeneration = 0;

/**
 * Returns the current conversation generation counter.
 * Increments each time the conversation store is cleared or reset on logout.
 * Used to discard in-flight responses that resolve after session termination.
 */
export function getConversationGeneration(): number {
  return conversationGeneration;
}

let state: CompanionConversationState = INITIAL_STATE;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Returns the current in-memory conversation state.
 * Referential stability is preserved when state has not changed.
 */
export function getConversationState(): CompanionConversationState {
  return state;
}

/**
 * Returns the current messages array.
 */
export function getConversationMessages(): ChatMessage[] {
  return state.messages;
}

/**
 * Returns the current active conversation context.
 */
export function getActiveConversationContext(): ActiveConversationContext | null {
  return state.activeContext;
}

/**
 * Updates the conversation messages using a new array or an updater function.
 */
export function setConversationMessages(
  updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[]),
): void {
  const nextMessages = typeof updater === "function" ? updater(state.messages) : updater;
  state = {
    ...state,
    messages: nextMessages,
  };
  notify();
}

/**
 * Updates the active conversation context.
 */
export function setActiveConversationContext(
  updater:
    | ActiveConversationContext
    | null
    | ((prev: ActiveConversationContext | null) => ActiveConversationContext | null),
): void {
  const nextContext = typeof updater === "function" ? updater(state.activeContext) : updater;
  state = {
    ...state,
    activeContext: nextContext,
  };
  notify();
}

/**
 * Appends a single message to the conversation.
 */
export function addConversationMessage(message: ChatMessage): void {
  state = {
    ...state,
    messages: [...state.messages, message],
  };
  notify();
}

/**
 * Updates a specific message by its ID.
 */
export function updateConversationMessage(
  messageId: string,
  updater: (msg: ChatMessage) => ChatMessage,
): void {
  state = {
    ...state,
    messages: state.messages.map((m) => (m.id === messageId ? updater(m) : m)),
  };
  notify();
}

/**
 * Completely resets the conversation messages and active context.
 * Called on explicit "Clear conversation", logout, or session termination.
 */
export function clearConversationStore(): void {
  conversationGeneration++;
  state = INITIAL_STATE;
  notify();
}

/**
 * Subscribes a listener callback to store mutations.
 * Returns an unsubscription cleanup function.
 */
export function subscribeConversationStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook subscribing to the in-memory companion conversation store.
 * Uses useSyncExternalStore for tear-free React 18/19 integration.
 */
export function useCompanionConversation() {
  const current = useSyncExternalStore(
    subscribeConversationStore,
    getConversationState,
    getConversationState,
  );

  return {
    messages: current.messages,
    activeContext: current.activeContext,
    setMessages: setConversationMessages,
    setActiveContext: setActiveConversationContext,
    addMessage: addConversationMessage,
    updateMessage: updateConversationMessage,
    clearConversation: clearConversationStore,
  };
}
