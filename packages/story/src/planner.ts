import type { ResearchReport, StoryBeat } from '@cineflow/shared';

/**
 * Story planner. Transforms the research report into story beats:
 * opening, hook, curiosity progression, emotional pacing, information
 * flow, reveal timing, ending, and call to action. Every beat traces
 * back to research material.
 */

export function planStory(report: ResearchReport): StoryBeat[] {
  const beats: StoryBeat[] = [];

  beats.push({
    id: 'beat-opening',
    type: 'opening',
    label: 'Opening',
    intent: `Set the scene with the topic and its stakes: ${report.executiveSummary.slice(0, 120)}`,
    sourceIds: report.citations.slice(0, 3).map((c) => c.sourceId),
  });

  if (report.viewerHooks.length > 0) {
    beats.push({
      id: 'beat-hook',
      type: 'hook',
      label: 'Hook',
      intent: report.viewerHooks[0]!,
      sourceIds: report.citations.slice(0, 2).map((c) => c.sourceId),
    });
  }

  const interesting = report.interestingFacts.slice(0, 3);
  for (const fact of interesting) {
    beats.push({
      id: `beat-curiosity-${fact.id ?? fact.statement.slice(0, 16)}`,
      type: 'curiosity-progression',
      label: 'Curiosity progression',
      intent: fact.statement,
      sourceIds: fact.id ? [fact.id] : [],
    });
  }

  const contradicted = report.verdicts.filter((v) => v.status === 'contradicted');
  if (contradicted.length > 0) {
    beats.push({
      id: 'beat-conflict',
      type: 'emotional-pacing',
      label: 'Emotional pacing',
      intent: `Sources disagree on ${contradicted.length} claims; present both sides for tension`,
      sourceIds: contradicted.map((v) => v.claimId),
    });
  }

  const timeline = report.timeline;
  if (timeline.length > 0) {
    beats.push({
      id: 'beat-info-flow',
      type: 'information-flow',
      label: 'Information flow',
      intent: `Walk the chronology from ${timeline[0]?.date} to ${timeline[timeline.length - 1]?.date}`,
      sourceIds: timeline.flatMap((e) => e.citationIds),
    });
    beats.push({
      id: 'beat-reveal',
      type: 'reveal',
      label: 'Reveal timing',
      intent: `Reveal the turning point at ${timeline[Math.floor(timeline.length / 2)]?.date ?? timeline[0]?.date}`,
      sourceIds: timeline[Math.floor(timeline.length / 2)]?.citationIds ?? [],
    });
  }

  beats.push({
    id: 'beat-ending',
    type: 'ending',
    label: 'Ending',
    intent: report.knowledgeGaps[0] ? `Close on what remains open: ${report.knowledgeGaps[0]}` : 'Close on the strongest supported finding',
    sourceIds: report.importantFacts.slice(0, 2).map((f) => f.id),
  });

  beats.push({
    id: 'beat-cta',
    type: 'call-to-action',
    label: 'Call to action',
    intent: 'Invite the audience to explore the topic further',
    sourceIds: [],
  });

  return beats;
}
