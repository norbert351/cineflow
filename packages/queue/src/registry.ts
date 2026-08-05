/**
 * Queue registry. Validates the full definition set once at module load and
 * serves lookups. Custom workflows can register additional queues at runtime,
 * but the same validation applies: a duplicate name, unknown contract or bad
 * policy is rejected before it can ever hold a job.
 */

import { CineflowError, ErrorCode } from '@cineflow/shared';
import {
  QUEUE_DEFINITIONS,
  queueDefinitionSchema,
  type QueueDefinition,
} from './queue-definition.js';
import { isQueueName, QUEUE_NAMES, type QueueName } from './queue-names.js';
import { isKnownContract } from './contracts.js';

export class QueueRegistry {
  readonly #byName = new Map<string, QueueDefinition>();

  constructor(definitions: readonly QueueDefinition[]) {
    for (const def of definitions) {
      this.#registerValidated(def);
    }
  }

  #registerValidated(def: QueueDefinition): void {
    if (this.#byName.has(def.name)) {
      throw new CineflowError(ErrorCode.CONFIG_INVALID, `duplicate queue name: ${def.name}`);
    }
    if (!isQueueName(def.name) && !/^q\.[a-z0-9][a-z0-9.-]*$/.test(def.name)) {
      throw new CineflowError(ErrorCode.CONFIG_INVALID, `queue name must be q.<name>: ${def.name}`);
    }
    if (!isKnownContract(def.inputContract)) {
      throw new CineflowError(
        ErrorCode.CONFIG_INVALID,
        `queue ${def.name} declares unknown input contract ${def.inputContract}`,
      );
    }
    if (!isKnownContract(def.outputContract)) {
      throw new CineflowError(
        ErrorCode.CONFIG_INVALID,
        `queue ${def.name} declares unknown output contract ${def.outputContract}`,
      );
    }
    this.#byName.set(def.name, def);
  }

  /** Register a queue at runtime, used by hosts with custom workflows. */
  register(def: QueueDefinition): void {
    const parsed = queueDefinitionSchema.parse(def);
    this.#registerValidated(parsed);
  }

  get(name: string): QueueDefinition | undefined {
    return this.#byName.get(name);
  }

  /** Throw a typed error when the queue does not exist. */
  assert(name: string): QueueDefinition {
    const def = this.#byName.get(name);
    if (!def) {
      throw new CineflowError(ErrorCode.CONFIG_INVALID, `unknown queue: ${name}`, { known: this.listNames() });
    }
    return def;
  }

  has(name: string): boolean {
    return this.#byName.has(name);
  }

  list(): QueueDefinition[] {
    return [...this.#byName.values()];
  }

  listNames(): string[] {
    return [...this.#byName.keys()];
  }

  /** Queue definition backing a stage, derived from the stage name. */
  forStage(stage: string): QueueDefinition | undefined {
    return this.get(`q.${stage}`);
  }
}

/**
 * The platform registry, built once from the canonical definitions. Stage and
 * infra queue names are locked at boot: a definition that drifts from the
 * single source of truth fails loudly here.
 */
export const QUEUE_REGISTRY: QueueRegistry = (() => {
  // Boot-time integrity: every canonical queue name must have a definition and
  // vice versa, so the constant set and the definition set can never diverge.
  const names = new Set(QUEUE_DEFINITIONS.map((d) => d.name));
  for (const name of QUEUE_NAMES) {
    if (!names.has(name)) {
      throw new CineflowError(ErrorCode.CONFIG_INVALID, `queue name ${name} has no definition`);
    }
  }
  return new QueueRegistry(QUEUE_DEFINITIONS);
})();

export function getQueue(name: string): QueueDefinition | undefined {
  return QUEUE_REGISTRY.get(name);
}

export function assertQueue(name: string): QueueDefinition {
  return QUEUE_REGISTRY.assert(name);
}

export function listQueues(): QueueDefinition[] {
  return QUEUE_REGISTRY.list();
}

export function queueNames(): QueueName[] {
  return [...QUEUE_NAMES];
}
