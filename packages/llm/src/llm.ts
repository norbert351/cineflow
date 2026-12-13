import type { LlmProviderConfig, LlmRequest, LlmResponse } from '@cineflow/shared';
import { llmProviderConfigSchema, llmResponseSchema } from '@cineflow/shared';

/**
 * LLM abstraction (Agent + Web access). OpenAI, Anthropic and DeepSeek
 * are supported. Unknown providers are rejected at
 * configuration time. Credentials live in environment variables
 * (OPENAI_API_KEY, ANTHROPIC_API_KEY) and are never part of configs,
 * requests, responses, logs or API payloads.
 */

export interface LlmProvider {
  readonly providerId: 'OPENAI' | 'ANTHROPIC' | 'DEEPSEEK';
  readonly model: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}

export interface HttpTransport {
  post(url: string, body: unknown, headers: Record<string, string>): Promise<{ status: number; body: unknown }>;
}

export type Env = Record<string, string | undefined>;

export class UnknownLlmProviderError extends Error {
  readonly code = 'UNKNOWN_LLM_PROVIDER';
  constructor(readonly provider: string) {
    super(`unknown LLM provider: ${provider}; supported providers are OPENAI, ANTHROPIC and DEEPSEEK`);
  }
}

export class MissingCredentialError extends Error {
  readonly code = 'MISSING_LLM_CREDENTIAL';
  constructor(readonly envVar: string) {
    super(`LLM credential ${envVar} is not configured`);
  }
}

function assertCredential(env: Env, envVar: string): string {
  const value = env[envVar];
  if (!value) throw new MissingCredentialError(envVar);
  return value;
}

interface ChatMessage { role: string; content: string }

function toMessages(request: LlmRequest): ChatMessage[] {
  const messages: ChatMessage[] = [];
  if (request.system) messages.push({ role: 'system', content: request.system });
  for (const message of request.messages) messages.push({ role: message.role, content: message.content });
  return messages;
}

function openAiChatUrl(env: Env): string {
  const base = env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1';
  return `${base.replace(/\/+$/, '')}/chat/completions`;
}

export class OpenAIProvider implements LlmProvider {
  readonly providerId = 'OPENAI' as const;
  readonly model: string;

  constructor(
    config: LlmProviderConfig,
    private readonly transport: HttpTransport,
    private readonly env: Env,
  ) {
    const parsed = llmProviderConfigSchema.parse(config);
    if (parsed.provider !== 'OPENAI') throw new Error('OpenAIProvider requires provider=OPENAI');
    this.model = parsed.model;
    this.config = parsed;
  }

  private readonly config: LlmProviderConfig;

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const apiKey = assertCredential(this.env, 'OPENAI_API_KEY');
    const result = await this.transport.post(openAiChatUrl(this.env), {
      model: this.model,
      messages: toMessages(request),
      ...(request.temperature ?? this.config.temperature ? { temperature: request.temperature ?? this.config.temperature } : {}),
      ...(request.maxTokens ?? this.config.maxTokens ? { max_tokens: request.maxTokens ?? this.config.maxTokens } : {}),
    }, {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    });
    if (result.status !== 200) throw new Error(`openai request failed with status ${result.status}`);
    const data = result.body as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const text = data.choices?.[0]?.message?.content ?? '';
    return llmResponseSchema.parse({
      text,
      usage: data.usage ? { promptTokens: data.usage.prompt_tokens ?? 0, completionTokens: data.usage.completion_tokens ?? 0 } : undefined,
      provider: 'OPENAI',
      model: this.model,
    });
  }
}

function anthropicMessagesUrl(env: Env): string {
  // AgentRouter style: base URL WITHOUT /v1 (e.g. https://agentrouter.org).
  const base = env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';
  return `${base.replace(/\/+$/, '')}/v1/messages`;
}

function deepSeekChatUrl(env: Env): string {
  const base = env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com';
  return `${base.replace(/\/+$/, '')}/chat/completions`;
}

export class DeepSeekProvider implements LlmProvider {
  readonly providerId = 'DEEPSEEK' as const;
  readonly model: string;

  constructor(
    config: LlmProviderConfig,
    private readonly transport: HttpTransport,
    private readonly env: Env,
  ) {
    const parsed = llmProviderConfigSchema.parse(config);
    if (parsed.provider !== 'DEEPSEEK') throw new Error('DeepSeekProvider requires provider=DEEPSEEK');
    this.model = parsed.model;
    this.config = parsed;
  }

  private readonly config: LlmProviderConfig;

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const apiKey = assertCredential(this.env, 'DEEPSEEK_API_KEY');
    const result = await this.transport.post(deepSeekChatUrl(this.env), {
      model: this.model,
      messages: toMessages(request),
      ...(request.temperature ?? this.config.temperature ? { temperature: request.temperature ?? this.config.temperature } : {}),
      ...(request.maxTokens ?? this.config.maxTokens ? { max_tokens: request.maxTokens ?? this.config.maxTokens } : {}),
    }, {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    });
    if (result.status !== 200) throw new Error(`deepseek request failed with status ${result.status}`);
    const data = result.body as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const text = data.choices?.[0]?.message?.content ?? '';
    return llmResponseSchema.parse({
      text,
      usage: data.usage ? { promptTokens: data.usage.prompt_tokens ?? 0, completionTokens: data.usage.completion_tokens ?? 0 } : undefined,
      provider: 'DEEPSEEK',
      model: this.model,
    });
  }
}

export class AnthropicProvider implements LlmProvider {
  readonly providerId = 'ANTHROPIC' as const;
  readonly model: string;

  constructor(
    config: LlmProviderConfig,
    private readonly transport: HttpTransport,
    private readonly env: Env,
  ) {
    const parsed = llmProviderConfigSchema.parse(config);
    if (parsed.provider !== 'ANTHROPIC') throw new Error('AnthropicProvider requires provider=ANTHROPIC');
    this.model = parsed.model;
    this.config = parsed;
  }

  private readonly config: LlmProviderConfig;

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const apiKey = this.env.ANTHROPIC_AUTH_TOKEN ?? assertCredential(this.env, 'ANTHROPIC_API_KEY');
    const system = request.system;
    const result = await this.transport.post(anthropicMessagesUrl(this.env), {
      model: this.model,
      system,
      messages: request.messages.filter((message) => message.role !== 'system').map((message) => ({ role: message.role, content: message.content })),
      max_tokens: request.maxTokens ?? this.config.maxTokens ?? 1024,
      ...(request.temperature ?? this.config.temperature ? { temperature: request.temperature ?? this.config.temperature } : {}),
    }, {
      ...(this.env.ANTHROPIC_AUTH_TOKEN
        ? { Authorization: `Bearer ${this.env.ANTHROPIC_AUTH_TOKEN}` }
        : { 'x-api-key': apiKey }),
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    });
    if (result.status !== 200) throw new Error(`anthropic request failed with status ${result.status}`);
    const data = result.body as { content?: Array<{ text?: string }>; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = data.content?.map((block) => block.text ?? '').join('') ?? '';
    return llmResponseSchema.parse({
      text,
      usage: data.usage ? { promptTokens: data.usage.input_tokens ?? 0, completionTokens: data.usage.output_tokens ?? 0 } : undefined,
      provider: 'ANTHROPIC',
      model: this.model,
    });
  }
}

/** Factory: the only place a provider id maps to an implementation. */
export function createLlmProvider(
  config: LlmProviderConfig,
  transport: HttpTransport,
  env: Env,
): LlmProvider {
  const parsed = llmProviderConfigSchema.parse(config);
  switch (parsed.provider) {
    case 'OPENAI':
      return new OpenAIProvider(parsed, transport, env);
    case 'ANTHROPIC':
      return new AnthropicProvider(parsed, transport, env);
    case 'DEEPSEEK':
      return new DeepSeekProvider(parsed, transport, env);
    default:
      throw new UnknownLlmProviderError(String(parsed.provider));
  }
}

/** User-facing choice: only ChatGPT (OPENAI) or Claude (ANTHROPIC). */
export const USER_FACING_PROVIDERS = ['OPENAI', 'ANTHROPIC'] as const;
