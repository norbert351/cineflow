import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { LlmProvider, LlmRequest, LlmResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface AgentRouterConfig {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
}

/**
 * AgentRouter LLM provider. AgentRouter (agentrouter.org) is an
 * OpenAI-compatible gateway: one sk- key, one base URL, access to Claude,
 * GPT, DeepSeek and more. Claude Code and Codex both connect to it the
 * same way (OPENAI_BASE_URL + OPENAI_API_KEY), so this provider is a thin
 * OpenAI chat-completions wrapper pointed at the router.
 */
export class AgentRouterProvider extends ProviderBase implements LlmProvider {
  readonly id = 'agentrouter' as const;
  readonly capabilities = ['llm'] as const;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultModel: string;

  constructor(config: AgentRouterConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl ?? 'https://agentrouter.org/v1';
    this.defaultModel = config.defaultModel ?? 'claude-sonnet-4-5';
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
          // router pricing varies by upstream model; report tokens only
          costUsd: 0,
        },
        model: body.model ?? this.defaultModel,
        structured,
      };
    });
  }
}
