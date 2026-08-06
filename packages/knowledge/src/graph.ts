import type { Citation, Entity, EntityType, ExtractedSource, KnowledgeGraph, Relationship, TimelineEvent } from '@cineflow/shared';

/**
 * Knowledge graph builder. Extracts entities (people, places, organizations,
 * events, animals, concepts, technologies) from extracted sources, links
 * them with typed relationships, and assembles a topic timeline.
 *
 * Deterministic and heuristic-based: named-entity extraction works from
 * capitalized multi-word spans and known-type dictionaries. An LLM-backed
 * extractor can be swapped in later without changing the graph contract.
 */

const TYPE_PATTERNS: Record<EntityType, RegExp[]> = {
  person: [/\b(?:Mr|Mrs|Ms|Dr|Prof|King|Queen|Emperor|President|General)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g],
  place: [/\b(?:Rome|Athens|Egypt|Gaul|Britain|Persia|China|Italy|Carthage|Jerusalem|Alexandria|Constantinople)\b/g],
  organization: [/\b(?:Roman Senate|Catholic Church|East India Company|United Nations|NASA|CERN|WHO|UNESCO)\b/g],
  event: [/\b(?:Punic Wars|Fall of Rome|Industrial Revolution|French Revolution|World War I|World War II|Cold War|Renaissance)\b/g],
  animal: [/\b(?:dodo|mammoth|jellyfish|octopus|axolotl|platypus|narwhal)\b/g],
  concept: [/\b(?:aqueduct|democracy|empire|gravity|evolution|photosynthesis|entropy|quantum entanglement)\b/g],
  technology: [/\b(?:concrete|steam engine|printing press|electricity|radio|television|internet|semiconductor|GPS|CRISPR)\b/g],
};

const TYPE_BY_NAME: Record<string, EntityType> = {
  Rome: 'place', Athens: 'place', Egypt: 'place', Gaul: 'place', Britain: 'place',
  'Punic Wars': 'event', 'Fall of Rome': 'event', 'Industrial Revolution': 'event',
  aqueduct: 'concept', democracy: 'concept', empire: 'concept',
  concrete: 'technology', 'steam engine': 'technology',
  dodo: 'animal', mammoth: 'animal', jellyfish: 'animal', octopus: 'animal',
};

const STOP_WORDS = new Set(['the', 'and', 'with', 'from', 'into', 'that', 'this', 'when', 'were', 'after', 'before', 'during']);

/** Scan an extracted source for known entities. */
export function extractEntities(source: ExtractedSource, options: { topic?: string } = {}): Entity[] {
  const found = new Map<string, Entity>();
  const text = `${source.title}\n${source.content}`;

  for (const [type, patterns] of Object.entries(TYPE_PATTERNS)) {
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const name = match[0];
        if (!found.has(name)) {
          found.set(name, { id: slugEntity(name), name, type: type as EntityType, aliases: [] });
        }
      }
    }
  }

  // Heuristic: capitalized consecutive words that repeat across the text
  // are likely named entities; classify by dictionary when known.
  const capitalized = text.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/g) ?? [];
  const counts = new Map<string, number>();
  for (const token of capitalized) {
    if (STOP_WORDS.has(token.toLowerCase())) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  for (const [token, count] of counts) {
    if (count < 2) continue;
    if (found.has(token)) continue;
    const type = TYPE_BY_NAME[token] ?? inferType(token);
    found.set(token, { id: slugEntity(token), name: token, type, aliases: [] });
  }

  const entities = [...found.values()];
  if (options.topic && !entities.some((e) => e.name.toLowerCase() === options.topic?.toLowerCase())) {
    entities.unshift({ id: slugEntity(options.topic), name: options.topic, type: 'concept' as const, aliases: [] });
  }
  return entities;
}

function inferType(name: string): EntityType {
  if (/^(the|a|an)\s+/i.test(name)) return 'concept';
  return 'person';
}

/** Stable id from a name. */
export function slugEntity(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * Build relationships between entities that co-occur in the same source,
 * or share a citation. The relationship type is a best-effort guess from
 * trigger phrases; unknown links default to related_to.
 */
export function linkEntities(entities: readonly Entity[], sources: readonly ExtractedSource[]): Relationship[] {
  const relationships: Relationship[] = [];
  const byId = new Map(entities.map((e) => [e.id, e]));

  for (const source of sources) {
    const present = entities.filter((e) => source.content.toLowerCase().includes(e.name.toLowerCase()));
    if (present.length < 2) continue;
    for (let i = 0; i < present.length; i += 1) {
      for (let j = i + 1; j < present.length; j += 1) {
        const a = present[i]!;
        const b = present[j]!;
        if (byId.has(a.id) && byId.has(b.id)) {
          relationships.push({
            source: a.id,
            target: b.id,
            type: inferRelationship(a, b, source.content),
            citationIds: [source.id],
          });
        }
      }
    }
  }
  return dedupeRelationships(relationships);
}

const RELATIONSHIP_TRIGGERS: Array<{ type: Relationship['type']; pattern: RegExp }> = [
  { type: 'born_in', pattern: /\b(?:was born in|born at|born near)\s+([A-Z][a-z]+)/ },
  { type: 'founded', pattern: /\b(?:founded|established|created)\s+([A-Z][a-z]+)/ },
  { type: 'discovered', pattern: /\b(?:discovered|invented|developed)\s+([A-Z][a-z]+)/ },
  { type: 'located_in', pattern: /\b(?:located in|situated in|built in)\s+([A-Z][a-z]+)/ },
  { type: 'occurred_during', pattern: /\b(?:occurred during|happened during|during the)\s+([A-Z][a-z]+)/ },
  { type: 'influenced', pattern: /\b(?:influenced by|inspired by)\s+([A-Z][a-z]+)/ },
  { type: 'studies', pattern: /\b(?:studies|research on|research into)\s+([A-Z][a-z]+)/ },
  { type: 'part_of', pattern: /\b(?:part of|member of)\s+([A-Z][a-z]+)/ },
];

function inferRelationship(a: Entity, b: Entity, content: string): Relationship['type'] {
  const lower = content.toLowerCase();
  for (const trigger of RELATIONSHIP_TRIGGERS) {
    if (trigger.pattern.test(lower)) {
      // prefer the trigger when it mentions one of the two entities nearby
      const match = content.match(trigger.pattern);
      if (match && (a.name.toLowerCase().includes(match[1]!.toLowerCase()) || b.name.toLowerCase().includes(match[1]!.toLowerCase()))) {
        return trigger.type;
      }
    }
  }
  return 'related_to';
}

function dedupeRelationships(list: readonly Relationship[]): Relationship[] {
  const seen = new Set<string>();
  const out: Relationship[] = [];
  for (const rel of list) {
    const key = `${rel.source}|${rel.target}|${rel.type}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(rel);
    }
  }
  return out;
}

/**
 * Assemble the topic timeline from dated mentions. Sources that state
 * "in 27 BC" or "in 410 AD" yield timeline events.
 */
export function buildTimeline(sources: readonly ExtractedSource[], entities: readonly Entity[]): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const yearPattern = /\bin\s+(-?\d{1,4})\s+(BC|AD|BCE|CE)?\b/gi;
  for (const source of sources) {
    for (const match of source.content.matchAll(yearPattern)) {
      const year = match[1]!;
      const era = (match[2] ?? 'AD').toUpperCase();
      const label = nearestSentence(source.content, match.index ?? 0);
      const mentioned = entities.filter((e) => label.toLowerCase().includes(e.name.toLowerCase()));
      events.push({
        date: `${year} ${era}`.trim(),
        label: label.slice(0, 160),
        entityIds: mentioned.map((e) => e.id),
        citationIds: [source.id],
      });
    }
  }
  return events.slice(0, 40);
}

function nearestSentence(text: string, index: number): string {
  const start = text.lastIndexOf('.', index) + 1;
  const end = text.indexOf('.', index);
  return text.slice(start, end > 0 ? end + 1 : index + 120).trim();
}

/** Build a full knowledge graph from extracted sources. */
export function buildKnowledgeGraph(
  topic: string,
  sources: readonly ExtractedSource[],
  _citations: readonly Citation[],
): KnowledgeGraph {
  const entities = dedupeEntities(sources.flatMap((source) => extractEntities(source, { topic })));
  const relationships = linkEntities(entities, sources);
  const timeline = buildTimeline(sources, entities);
  return { topic, entities, relationships, timeline };
}

function dedupeEntities(list: readonly Entity[]): Entity[] {
  const seen = new Map<string, Entity>();
  for (const entity of list) {
    const existing = seen.get(entity.id);
    if (existing) {
      existing.aliases = [...new Set([...existing.aliases, ...entity.aliases])];
      if (!existing.description && entity.description) existing.description = entity.description;
    } else {
      seen.set(entity.id, { ...entity });
    }
  }
  return [...seen.values()];
}
