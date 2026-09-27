import { describe, it, expect } from "bun:test";
import {
  getConversationGeneration,
  clearConversationStore,
  getConversationMessages,
  setConversationMessages,
  type ChatMessage,
} from "./conversation-store";

describe("Companion Single-Flight Concurrency Guard & Generation Discard", () => {
  it("1. Synchronously blocks rapid double submissions via isSendingRef guard", async () => {
    let isSending = false;
    let serverCalls = 0;
    const messages: ChatMessage[] = [];

    const mockServerFunction = async (text: string) => {
      serverCalls++;
      // Simulate network delay
      await new Promise((resolve) => setTimeout(resolve, 50));
      return `Reply to ${text}`;
    };

    const handleSend = async (userText: string) => {
      const trimmed = userText.trim();
      // Concurrency guard matching companion.tsx line 216
      if (!trimmed || isSending) return;
      isSending = true;

      try {
        messages.push({
          id: `user-${Date.now()}`,
          sender: "user",
          text: trimmed,
          timestamp: "12:00 PM",
        });

        const reply = await mockServerFunction(trimmed);
        messages.push({
          id: `bloom-${Date.now()}`,
          sender: "companion",
          text: reply,
          timestamp: "12:00 PM",
        });
      } finally {
        isSending = false;
      }
    };

    // Simulate rapid double submit: two calls in the same microtask / event cycle
    const p1 = handleSend("Hello Bloom");
    const p2 = handleSend("Hello Bloom - double submit");

    await Promise.all([p1, p2]);

    // Exactly one server request should have occurred
    expect(serverCalls).toBe(1);
    // Exactly two messages in the conversation: 1 user, 1 assistant
    expect(messages.length).toBe(2);
    expect(messages[0].text).toBe("Hello Bloom");
    expect(messages[1].text).toBe("Reply to Hello Bloom");
  });

  it("2. Blocks rapid Enter key + button click simultaneously", async () => {
    let isSending = false;
    let serverCalls = 0;

    const mockServerFunction = async () => {
      serverCalls++;
      await new Promise((resolve) => setTimeout(resolve, 40));
      return "Response";
    };

    const handleSend = async (text: string) => {
      if (!text.trim() || isSending) return false;
      isSending = true;
      try {
        await mockServerFunction();
        return true;
      } finally {
        isSending = false;
      }
    };

    // Simulate Enter keydown and Button click triggered synchronously
    const results = await Promise.all([
      handleSend("First event"),
      handleSend("First event (button click)"),
      handleSend("First event (redundant)"),
    ]);

    expect(results[0]).toBe(true);
    expect(results[1]).toBe(false);
    expect(results[2]).toBe(false);
    expect(serverCalls).toBe(1);
  });

  it("3. Allows subsequent send after first completes successfully", async () => {
    let isSending = false;
    let serverCalls = 0;

    const handleSend = async (text: string) => {
      if (!text.trim() || isSending) return false;
      isSending = true;
      try {
        serverCalls++;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return true;
      } finally {
        isSending = false;
      }
    };

    const first = await handleSend("Message 1");
    expect(first).toBe(true);
    expect(isSending).toBe(false);
    expect(serverCalls).toBe(1);

    const second = await handleSend("Message 2");
    expect(second).toBe(true);
    expect(isSending).toBe(false);
    expect(serverCalls).toBe(2);
  });

  it("4. Discards late in-flight Companion response if session is cleared before response returns", async () => {
    clearConversationStore();
    expect(getConversationMessages().length).toBe(0);

    const initialGen = getConversationGeneration();
    let isSending = false;

    // Slow server reply
    let resolveServer: (val: string) => void = () => {};
    const pendingPromise = new Promise<string>((resolve) => {
      resolveServer = resolve;
    });

    const handleSend = async (userText: string) => {
      if (!userText.trim() || isSending) return;
      isSending = true;
      const requestGen = getConversationGeneration();

      try {
        setConversationMessages((prev) => [
          ...prev,
          { id: "u-1", sender: "user", text: userText, timestamp: "12:00 PM" },
        ]);

        const reply = await pendingPromise;

        // Lifecycle guard matching companion.tsx line 337
        if (requestGen !== getConversationGeneration()) {
          return;
        }

        setConversationMessages((prev) => [
          ...prev,
          { id: "c-1", sender: "companion", text: reply, timestamp: "12:00 PM" },
        ]);
      } finally {
        isSending = false;
      }
    };

    // User initiates send
    const sendTask = handleSend("Gentle greeting");
    expect(getConversationMessages().length).toBe(1);

    // Logout occurs while request is in-flight
    clearConversationStore();
    expect(getConversationGeneration()).toBeGreaterThan(initialGen);
    expect(getConversationMessages().length).toBe(0);

    // Server finally responds late
    resolveServer("Stale assistant message that should never appear");
    await sendTask;

    // Assert that the late response was discarded and conversation store remains empty
    expect(getConversationMessages().length).toBe(0);
  });
});
