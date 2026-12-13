import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { LlmProvider, LlmRequest, LlmResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface DeepSeekConfig {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
  inputCostPerMillionUsd?: number;
  outputCostPerMillionUsd?: number;
}

/** Direct DeepSeek API adapter using its OpenAI-compatible chat-completions endpoint. */
export class DeepSeekProvider extends ProviderBase implements LlmProvider {
  readonly id = 'deepseek' as const;
  readonly capabilities = ['llm'] as const;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultModel: string;
  private readonly inputCost: number;
  private readonly outputCost: number;

  constructor(config: DeepSeekConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://api.deepseek.com').replace(/\/$/, '');
    this.defaultModel = config.defaultModel ?? 'deepseek-chat';
    this.inputCost = config.inputCostPerMillionUsd ?? 0;
    this.outputCost = config.outputCostPerMillionUsd ?? 0;
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: request.model ?? this.defaultModel,
          messages: request.messages,
          max_tokens: request.maxTokens,
          temperature: request.temperature,
          ...(request.jsonSchema ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal,
      });
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      const body = JSON.parse(raw) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        model?: string;
      };
      const content = body.choices?.[0]?.message?.content ?? '';
      const usage = body.usage ?? {};
      let structured: unknown;
      if (request.jsonSchema) {
        try { structured = JSON.parse(content) as unknown; } catch { structured = undefined; }
      }
      const inputTokens = usage.prompt_tokens ?? 0;
      const outputTokens = usage.completion_tokens ?? 0;
      return {
        text: content,
        model: body.model ?? request.model ?? this.defaultModel,
        structured,
        usage: {
          inputTokens,
          outputTokens,
          costUsd: (inputTokens * this.inputCost + outputTokens * this.outputCost) / 1_000_000,
        },
      };
    });
  }
}
