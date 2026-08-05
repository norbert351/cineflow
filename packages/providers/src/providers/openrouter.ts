import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { LlmProvider, LlmRequest, LlmResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface OpenRouterConfig {
  apiKey: string;
  defaultModel?: string;
}

/**
 * OpenRouter chat completions provider. OpenAI-compatible surface: auth
 * header, request normalization, response normalization to LlmResult,
 * error normalization. No business logic.
 */
export class OpenRouterProvider extends ProviderBase implements LlmProvider {
  readonly id = 'openrouter' as const;
  readonly capabilities = ['llm'] as const;

  private readonly apiKey: string;
  private readonly defaultModel: string;

  constructor(config: OpenRouterConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.defaultModel = config.defaultModel ?? 'openai/gpt-4o';
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json',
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
          costUsd: estimateOpenRouterCost(
            usage.prompt_tokens ?? 0,
            usage.completion_tokens ?? 0,
            body.model ?? this.defaultModel,
          ),
        },
        model: body.model ?? this.defaultModel,
        structured,
      };
    });
  }
}

/** Rough per-model pricing in USD per 1M tokens. Keep in one place. */
const PRICING: Record<string, { inputPerM: number; outputPerM: number }> = {
  'openai/gpt-4o': { inputPerM: 2.5, outputPerM: 10 },
  'openai/gpt-4o-mini': { inputPerM: 0.15, outputPerM: 0.6 },
  'anthropic/claude-sonnet-4': { inputPerM: 3, outputPerM: 15 },
  'anthropic/claude-sonnet-4-5': { inputPerM: 3, outputPerM: 15 },
};

export function estimateOpenRouterCost(inputTokens: number, outputTokens: number, model: string): number {
  const pricing = PRICING[model] ?? { inputPerM: 1, outputPerM: 3 };
  return (inputTokens / 1_000_000) * pricing.inputPerM + (outputTokens / 1_000_000) * pricing.outputPerM;
}
