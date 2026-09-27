import { GoogleGenAI } from "@google/genai";
import type { CompanionProvider, CompanionProviderInput } from "../provider";
import { buildBloomSystemPrompt, sanitizeWriteSuccessClaims } from "../persona";
import { getServerConfig } from "@/lib/config.server";

export const DEFAULT_GEMINI_TIMEOUT_MS = 15_000;

export class GeminiProvider implements CompanionProvider {
  private apiKey?: string;
  private model: string;
  public readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    const config = getServerConfig();
    this.apiKey = options?.apiKey || config.geminiApiKey;
    this.model = options?.model || config.geminiModel;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS;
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

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort(new Error(`Gemini request timed out after ${this.timeoutMs}ms`));
    }, this.timeoutMs);

    const timeoutPromise = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        "abort",
        () => {
          reject(new Error(`Gemini request timed out after ${this.timeoutMs}ms`));
        },
        { once: true },
      );
    });

    try {
      const generatePromise = ai.models.generateContent({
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
          abortSignal: controller.signal,
          httpOptions: { timeout: this.timeoutMs },
        },
      });

      const response = await Promise.race([generatePromise, timeoutPromise]);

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
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
