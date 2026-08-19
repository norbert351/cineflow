import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { LlmProvider, LlmRequest, LlmResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface ClaudeConfig {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
  /** ANTHROPIC_AUTH_TOKEN style: send the key as a Bearer token instead of
   *  the x-api-key header (required by anthropic-compatible gateways such as
   *  AgentRouter). */
  bearerAuth?: boolean;
}

/**
 * Anthropic Claude messages provider. Thin wrapper only: auth header,
 * request normalization (system messages move to the top-level system
 * field), response normalization to LlmResult, error normalization.
 * No business logic.
 */
export class ClaudeProvider extends ProviderBase implements LlmProvider {
  readonly id = 'claude' as const;
  readonly capabilities = ['llm'] as const;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultModel: string;
  private readonly bearerAuth: boolean;

  constructor(config: ClaudeConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    // Anthropic-compatible gateways (AgentRouter) use the base URL WITHOUT
    // /v1; the messages path is appended here, matching how the Anthropic
    // SDK builds https://api.anthropic.com/v1/messages from the base.
    this.baseUrl = (config.baseUrl ?? 'https://api.anthropic.com').replace(/\/+$/, '');
    this.defaultModel = config.defaultModel ?? 'claude-sonnet-4-5';
    this.bearerAuth = config.bearerAuth ?? false;
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    return this.run(async (signal) => {
      const model = request.model ?? this.defaultModel;
      const systemMessage = request.messages.find((message) => message.role === 'system');
      const messages = request.messages
        .filter((message) => message.role !== 'system')
        .map((message) => ({ role: message.role, content: message.content }));
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
      };
      if (this.bearerAuth) {
        headers.authorization = `Bearer ${this.apiKey}`;
      } else {
        headers['x-api-key'] = this.apiKey;
      }
      const response = await this.fetchImpl(`${this.baseUrl}/v1/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          max_tokens: request.maxTokens ?? 1024,
          ...(systemMessage ? { system: systemMessage.content } : {}),
          messages,
          temperature: request.temperature,
        }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        model?: string;
      };
      const textBlock = body.content?.find((block) => block.type === 'text');
      const content = textBlock?.text ?? '';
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
          inputTokens: usage.input_tokens ?? 0,
          outputTokens: usage.output_tokens ?? 0,
          costUsd: estimateClaudeCost(usage.input_tokens ?? 0, usage.output_tokens ?? 0, body.model ?? model),
        },
        model: body.model ?? model,
        structured,
      };
    });
  }
}

/** Rough per-model pricing in USD per 1M tokens. Keep in one place. */
const PRICING: Record<string, { inputPerM: number; outputPerM: number }> = {
  'claude-sonnet-4-5': { inputPerM: 3, outputPerM: 15 },
  'claude-sonnet-4': { inputPerM: 3, outputPerM: 15 },
  'claude-opus-4-1': { inputPerM: 15, outputPerM: 75 },
  'claude-haiku-4-5': { inputPerM: 1, outputPerM: 5 },
};

export function estimateClaudeCost(inputTokens: number, outputTokens: number, model: string): number {
  const pricing = PRICING[model] ?? { inputPerM: 1, outputPerM: 3 };
  return (inputTokens / 1_000_000) * pricing.inputPerM + (outputTokens / 1_000_000) * pricing.outputPerM;
}
