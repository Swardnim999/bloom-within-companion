import { GoogleGenAI } from "@google/genai";
import type { CompanionProvider, CompanionProviderInput } from "../provider";
import { buildBloomSystemPrompt, sanitizeWriteSuccessClaims } from "../persona";
import { getServerConfig } from "@/lib/config.server";

export class GeminiProvider implements CompanionProvider {
  private apiKey?: string;
  private model: string;

  constructor(options?: { apiKey?: string; model?: string }) {
    const config = getServerConfig();
    this.apiKey = options?.apiKey || config.geminiApiKey;
    this.model = options?.model || config.geminiModel;
  }

  async generateReply(input: CompanionProviderInput): Promise<string> {
    if (!this.apiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const ai = new GoogleGenAI({ apiKey: this.apiKey });

    const contents = [
      ...input.history.map((item) => ({
        role: item.role === "companion" ? "model" : "user",
        parts: [{ text: item.content }],
      })),
      {
        role: "user",
        parts: [{ text: input.message }],
      },
    ];

    try {
      const response = await ai.models.generateContent({
        model: this.model,
        contents,
        config: {
          systemInstruction: buildBloomSystemPrompt(
            input.context,
            input.relevancePlan,
            input.activeContext,
            input.readActionResult,
          ),
          temperature: 0.7,
          maxOutputTokens: 600,
        },
      });

      const text = response.text?.trim();
      if (!text) {
        return "I'm here with you, holding a quiet space for your thoughts. 🌸";
      }

      return sanitizeWriteSuccessClaims(text, input.message);
    } catch (error) {
      // Server-only logging without exposing secrets or user tokens
      console.error(
        "[GeminiProvider] Error communicating with Gemini API:",
        error instanceof Error ? error.message : "Unknown error",
      );
      throw error;
    }
  }
}
