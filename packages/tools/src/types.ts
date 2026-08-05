import type { ToolId } from '@cineflow/shared';

/**
 * Tool layer. Agents call tools, tools call providers. Tools are the only
 * surface that knows about providers at all, and even they stay
 * provider-agnostic: a tool routes by capability, not by name.
 */

export interface ToolContext {
  /** Provider resolution and registry access. */
  providers: {
    byCapability(
      capability: 'stock-video' | 'stock-image' | 'image-generation' | 'web-research' | 'tts' | 'music' | 'sfx' | 'llm' | 'render' | 'storage',
    ): unknown[];
  };
}

export interface Tool<I = unknown, O = unknown> {
  readonly id: ToolId;
  /** Human summary for agents, e.g. "search stock video clips". */
  readonly description: string;
  execute(input: I, context: ToolContext): Promise<O>;
}
