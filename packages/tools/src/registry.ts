import type { ToolId } from '@cineflow/shared';
import type { Tool } from './types.js';

/**
 * Registry of every tool. Agents resolve tools by id and never import
 * concrete classes. Adding a tool registers it once; agents stay unchanged.
 */
export class ToolRegistry {
  private readonly tools = new Map<ToolId, Tool>();

  register(tool: Tool): void {
    if (this.tools.has(tool.id)) {
      throw new Error(`tool ${tool.id} is already registered`);
    }
    this.tools.set(tool.id, tool);
  }

  get(id: ToolId): Tool {
    const tool = this.tools.get(id);
    if (!tool) {
      throw new Error(`tool ${id} is not registered`);
    }
    return tool;
  }

  tryGet(id: ToolId): Tool | undefined {
    return this.tools.get(id);
  }

  ids(): ToolId[] {
    return [...this.tools.keys()];
  }
}
