import type { CompanionContext } from "./context";
import type { RelevantContextPlan } from "./context-relevance";
import type { ActiveConversationContext } from "./conversation-context";

import type { CompanionActionResult } from "./actions";

export type CompanionMessageRole = "user" | "companion";

export type CompanionHistoryMessage = {
  role: CompanionMessageRole;
  content: string;
};

export type CompanionProviderInput = {
  message: string;
  history: CompanionHistoryMessage[];
  context: CompanionContext;
  relevancePlan?: RelevantContextPlan;
  activeContext?: ActiveConversationContext | null;
  readActionResult?: CompanionActionResult | null;
};

export interface CompanionProvider {
  generateReply(input: CompanionProviderInput): Promise<string>;
}

let activeProvider: CompanionProvider | null = null;

/**
 * Allows swapping or mocking the active AI provider (used in tests and provider extensions).
 */
export function setCompanionProvider(provider: CompanionProvider | null): void {
  activeProvider = provider;
}

export function getActiveCompanionProvider(): CompanionProvider | null {
  return activeProvider;
}

export async function getCompanionProvider(): Promise<CompanionProvider> {
  if (activeProvider) return activeProvider;
  const { GeminiProvider } = await import("./providers/gemini");
  return new GeminiProvider();
}
