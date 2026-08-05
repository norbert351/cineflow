import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { LlmProvider, LlmRequest, LlmResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface GeminiConfig {
  apiKey: string;
  defaultModel?: string;
}

/**
 * Gemini generateContent provider. Thin wrapper only: query key, request
 * normalization (system messages move to systemInstruction), response
 * normalization to LlmResult, error normalization. No business logic.
 */
export class GeminiProvider extends ProviderBase implements LlmProvider {
  readonly id = 'gemini' as const;
  readonly capabilities = ['llm'] as const;

  private readonly apiKey: string;
  private readonly defaultModel: string;

  constructor(config: GeminiConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.defaultModel = config.defaultModel ?? 'gemini-2.0-flash';
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    return this.run(async (signal) => {
      const model = request.model ?? this.defaultModel;
      const systemMessage = request.messages.find((message) => message.role === 'system');
      const contents = request.messages
        .filter((message) => message.role !== 'system')
        .map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        }));
      const response = await this.fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            contents,
            ...(systemMessage ? { systemInstruction: { parts: [{ text: systemMessage.content }] } } : {}),
            generationConfig: {
              maxOutputTokens: request.maxTokens,
              temperature: request.temperature,
              ...(request.jsonSchema
                ? { responseMimeType: 'application/json', responseSchema: request.jsonSchema }
                : {}),
            },
          }),
          signal,
        },
      );
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; completionTokenCount?: number };
        modelVersion?: string;
      };
      const content = body.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const usage = body.usageMetadata ?? {};
      let structured: unknown;
      if (request.jsonSchema) {
        try {
          structured = JSON.parse(content) as unknown;
        } catch {
          structured = undefined;
        }
      }
      return {
        text: content,
        usage: {
          inputTokens: usage.promptTokenCount ?? 0,
          outputTokens: usage.completionTokenCount ?? 0,
          costUsd: estimateGeminiCost(
            usage.promptTokenCount ?? 0,
            usage.completionTokenCount ?? 0,
            body.modelVersion ?? model,
          ),
        },
        model: body.modelVersion ?? model,
        structured,
      };
    });
  }
}

/** Rough per-model pricing in USD per 1M tokens. Keep in one place. */
const PRICING: Record<string, { inputPerM: number; outputPerM: number }> = {
  'gemini-2.0-flash': { inputPerM: 0.3, outputPerM: 1.5 },
  'gemini-2.5-flash': { inputPerM: 0.3, outputPerM: 2.5 },
  'gemini-2.5-pro': { inputPerM: 1.25, outputPerM: 10 },
};

export function estimateGeminiCost(inputTokens: number, outputTokens: number, model: string): number {
  const pricing = PRICING[model] ?? { inputPerM: 1, outputPerM: 3 };
  return (inputTokens / 1_000_000) * pricing.inputPerM + (outputTokens / 1_000_000) * pricing.outputPerM;
}
