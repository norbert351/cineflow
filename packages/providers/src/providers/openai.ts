import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { LlmProvider, LlmRequest, LlmResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface OpenAiConfig {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
}

/**
 * OpenAI chat completions provider. Thin wrapper only: auth header, request
 * normalization, response normalization to LlmResult, error normalization.
 * No business logic.
 */
export class OpenAIProvider extends ProviderBase implements LlmProvider {
  readonly id = 'openai' as const;
  readonly capabilities = ['llm', 'tts'] as const;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultModel: string;

  constructor(config: OpenAiConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl ?? 'https://api.openai.com/v1';
    this.defaultModel = config.defaultModel ?? 'gpt-4o';
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: request.model ?? this.defaultModel,
          messages: request.messages,
          max_tokens: request.maxTokens,
          temperature: request.temperature,
          ...(request.jsonSchema
            ? {
                response_format: {
                  type: 'json_schema',
                  json_schema: {
                    name: request.schemaName ?? 'output',
                    schema: request.jsonSchema,
                  },
                },
              }
            : {}),
        }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        model?: string;
      };
      const content = body.choices?.[0]?.message?.content ?? '';
      const usage = body.usage ?? {};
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
          inputTokens: usage.prompt_tokens ?? 0,
          outputTokens: usage.completion_tokens ?? 0,
          costUsd: estimateOpenAiCost(usage.prompt_tokens ?? 0, usage.completion_tokens ?? 0, body.model ?? this.defaultModel),
        },
        model: body.model ?? this.defaultModel,
        structured,
      };
    });
  }
}

/** Rough per-model pricing in USD per 1M tokens. Keep in one place. */
const PRICING: Record<string, { inputPerM: number; outputPerM: number }> = {
  'gpt-4o': { inputPerM: 2.5, outputPerM: 10 },
  'gpt-4o-mini': { inputPerM: 0.15, outputPerM: 0.6 },
};

export function estimateOpenAiCost(inputTokens: number, outputTokens: number, model: string): number {
  const pricing = PRICING[model] ?? { inputPerM: 1, outputPerM: 3 };
  return (inputTokens / 1_000_000) * pricing.inputPerM + (outputTokens / 1_000_000) * pricing.outputPerM;
}
