import { randomUUID } from 'node:crypto';
import {
  approveNicheSelection, channelResearchRunSchema, channelStrategySchema, nicheCandidateSchema,
  rankNicheCandidates, startChannelResearch, type ChannelResearchRun, type ChannelStrategy, type NicheCandidate,
} from '@cineflow/research';
import { Database } from './db.js';

/** Tenant-scoped durable store for channel-level research and approval. */
export class PostgresChannelIntelligenceRepository {
  constructor(private readonly db: Database) {}

  async start(input: { organizationId: string; userId: string; channelId: string; mode: 'new_channel' | 'niche_review' }) {
    return this.db.tx({ organizationId: input.organizationId, userId: input.userId }, async q => {
      const channel = await q<Array<{ channel_id: string }>>`SELECT channel_id FROM channels WHERE organization_id = ${input.organizationId} AND channel_id = ${input.channelId} FOR UPDATE`;
      if (!channel[0]) throw new Error('Channel not found in this organization.');
      const activeRows = await q<Array<{ strategy_id: string; organization_id: string; channel_id: string; version: number; niche: string; sub_niche: string; audience: string; source_research_run_id: string; status: 'active' | 'superseded'; approved_at: Date }>>`
        SELECT strategy_id, organization_id, channel_id, version, niche, sub_niche, audience, source_research_run_id, status, approved_at
        FROM saas.channel_strategies WHERE organization_id = ${input.organizationId} AND channel_id = ${input.channelId} AND status = 'active' FOR UPDATE`;
      const current = activeRows[0] ? channelStrategySchema.parse({
        organizationId: activeRows[0].organization_id, channelId: activeRows[0].channel_id, version: activeRows[0].version,
        niche: activeRows[0].niche, subNiche: activeRows[0].sub_niche, audience: activeRows[0].audience,
        sourceResearchRunId: activeRows[0].source_research_run_id, status: activeRows[0].status, approvedAt: activeRows[0].approved_at.toISOString(),
      }) : undefined;
      const run = startChannelResearch({ id: randomUUID(), organizationId: input.organizationId, channelId: input.channelId, mode: input.mode, activeStrategy: current });
      await q`INSERT INTO saas.channel_research_runs (research_run_id, organization_id, channel_id, research_mode, status, replaces_strategy_version, started_at) VALUES (${run.id}, ${run.organizationId}, ${run.channelId}, ${run.mode}, ${run.status}, ${run.replacesStrategyVersion ?? null}, ${run.startedAt})`;
      return run;
    });
  }

  async saveCandidates(input: { organizationId: string; userId: string; runId: string; candidates: NicheCandidate[] }) {
    if (input.candidates.length === 0) throw new Error('Research must produce at least one niche candidate.');
    return this.db.tx({ organizationId: input.organizationId, userId: input.userId }, async q => {
      const rows = await q<Array<{ research_run_id: string; organization_id: string; channel_id: string; research_mode: 'new_channel' | 'niche_review'; status: ChannelResearchRun['status']; started_at: Date; completed_at: Date | null; replaces_strategy_version: number | null }>>`
        SELECT research_run_id, organization_id, channel_id, research_mode, status, started_at, completed_at, replaces_strategy_version
        FROM saas.channel_research_runs WHERE organization_id = ${input.organizationId} AND research_run_id = ${input.runId} FOR UPDATE`;
      const row = rows[0];
      if (!row) throw new Error('Research run not found.');
      if (row.status !== 'researching') throw new Error('Research run is no longer accepting candidates.');
      const ranked = rankNicheCandidates(input.candidates);
      for (const c of ranked) {
        await q`INSERT INTO saas.niche_candidates (candidate_id, organization_id, channel_id, research_run_id, niche, sub_niche, audience, score, signals, evidence, rationale, risks, content_angles, evidence_ready)
          VALUES (${c.id}, ${input.organizationId}, ${row.channel_id}, ${input.runId}, ${c.niche}, ${c.subNiche}, ${c.audience}, ${c.score}, ${q.json(c.signals)}, ${q.json(c.evidence)}, ${c.rationale}, ${q.json(c.risks)}, ${q.json(c.contentAngles)}, ${c.evidenceReady})`;
      }
      await q`UPDATE saas.channel_research_runs SET status = 'awaiting_approval', completed_at = now(), updated_at = now() WHERE organization_id = ${input.organizationId} AND research_run_id = ${input.runId}`;
      return ranked;
    });
  }

  async getRun(organizationId: string, userId: string, runId: string) {
    return this.db.tx({ organizationId, userId }, async q => {
      const runs = await q<Array<{ research_run_id: string; organization_id: string; channel_id: string; research_mode: 'new_channel' | 'niche_review'; status: ChannelResearchRun['status']; started_at: Date; completed_at: Date | null; replaces_strategy_version: number | null; approved_candidate_id: string | null }>>`
        SELECT research_run_id, organization_id, channel_id, research_mode, status, started_at, completed_at, replaces_strategy_version, approved_candidate_id
        FROM saas.channel_research_runs WHERE organization_id = ${organizationId} AND research_run_id = ${runId}`;
      const r = runs[0];
      if (!r) return undefined;
      const candidates = await q<Array<{ candidate_id: string; niche: string; sub_niche: string; audience: string; rationale: string; signals: NicheCandidate['signals']; evidence: NicheCandidate['evidence']; risks: string[]; content_angles: string[]; score: number; evidence_ready: boolean }>>`
        SELECT candidate_id, niche, sub_niche, audience, rationale, signals, evidence, risks, content_angles, score, evidence_ready
        FROM saas.niche_candidates WHERE organization_id = ${organizationId} AND research_run_id = ${runId} ORDER BY score DESC`;
      return channelResearchRunSchema.parse({
        id: r.research_run_id, organizationId: r.organization_id, channelId: r.channel_id, mode: r.research_mode, status: r.status,
        startedAt: r.started_at.toISOString(), ...(r.completed_at ? { completedAt: r.completed_at.toISOString() } : {}),
        candidates: candidates.map(c => nicheCandidateSchema.parse({ id: c.candidate_id, niche: c.niche, subNiche: c.sub_niche, audience: c.audience, rationale: c.rationale, signals: c.signals, evidence: c.evidence, risks: c.risks, contentAngles: c.content_angles, score: Number(c.score), evidenceReady: c.evidence_ready })),
        ...(r.approved_candidate_id ? { approvedCandidateId: r.approved_candidate_id } : {}),
        ...(r.replaces_strategy_version ? { replacesStrategyVersion: r.replaces_strategy_version } : {}),
      });
    });
  }

  async approve(input: { organizationId: string; userId: string; runId: string; candidateId: string }) {
    return this.db.tx({ organizationId: input.organizationId, userId: input.userId }, async q => {
      const rows = await q<Array<{ research_run_id: string; organization_id: string; channel_id: string; research_mode: 'new_channel' | 'niche_review'; status: ChannelResearchRun['status']; started_at: Date; completed_at: Date | null; replaces_strategy_version: number | null; approved_candidate_id: string | null }>>`
        SELECT research_run_id, organization_id, channel_id, research_mode, status, started_at, completed_at, replaces_strategy_version, approved_candidate_id
        FROM saas.channel_research_runs WHERE organization_id = ${input.organizationId} AND research_run_id = ${input.runId} FOR UPDATE`;
      const row = rows[0];
      if (!row) throw new Error('Research run not found.');
      const candidateRows = await q<Array<{ candidate_id: string; niche: string; sub_niche: string; audience: string; rationale: string; signals: NicheCandidate['signals']; evidence: NicheCandidate['evidence']; risks: string[]; content_angles: string[] }>>`
        SELECT candidate_id, niche, sub_niche, audience, rationale, signals, evidence, risks, content_angles
        FROM saas.niche_candidates WHERE organization_id = ${input.organizationId} AND research_run_id = ${input.runId} ORDER BY score DESC`;
      const run = channelResearchRunSchema.parse({
        id: row.research_run_id, organizationId: row.organization_id, channelId: row.channel_id,
        mode: row.research_mode, status: row.status, startedAt: row.started_at.toISOString(),
        ...(row.completed_at ? { completedAt: row.completed_at.toISOString() } : {}),
        ...(row.replaces_strategy_version ? { replacesStrategyVersion: row.replaces_strategy_version } : {}),
        candidates: candidateRows.map(c => nicheCandidateSchema.parse({
          id: c.candidate_id, niche: c.niche, subNiche: c.sub_niche, audience: c.audience,
          rationale: c.rationale, signals: c.signals, evidence: c.evidence, risks: c.risks, contentAngles: c.content_angles,
        })),
      });
      const strategies = await q<Array<{ organization_id: string; channel_id: string; version: number; niche: string; sub_niche: string; audience: string; source_research_run_id: string; status: 'active' | 'superseded'; approved_at: Date }>>`
        SELECT organization_id, channel_id, version, niche, sub_niche, audience, source_research_run_id, status, approved_at
        FROM saas.channel_strategies WHERE organization_id = ${input.organizationId} AND channel_id = ${row.channel_id} AND status = 'active' FOR UPDATE`;
      const s = strategies[0];
      const current: ChannelStrategy | undefined = s ? channelStrategySchema.parse({ organizationId: s.organization_id, channelId: s.channel_id, version: s.version, niche: s.niche, subNiche: s.sub_niche, audience: s.audience, sourceResearchRunId: s.source_research_run_id, status: s.status, approvedAt: s.approved_at.toISOString() }) : undefined;
      const decision = approveNicheSelection({ run, candidateId: input.candidateId, currentStrategy: current });
      if (current) await q`UPDATE saas.channel_strategies SET status = 'superseded' WHERE organization_id = ${input.organizationId} AND channel_id = ${row.channel_id} AND status = 'active'`;
      const strategyId = randomUUID();
      await q`INSERT INTO saas.channel_strategies (strategy_id, organization_id, channel_id, version, niche, sub_niche, audience, source_research_run_id, status, approved_at)
        VALUES (${strategyId}, ${input.organizationId}, ${row.channel_id}, ${decision.strategy.version}, ${decision.strategy.niche}, ${decision.strategy.subNiche}, ${decision.strategy.audience}, ${run.id}, 'active', ${decision.strategy.approvedAt})`;
      await q`UPDATE saas.channel_research_runs SET status = 'approved', approved_candidate_id = ${input.candidateId}, updated_at = now() WHERE organization_id = ${input.organizationId} AND research_run_id = ${input.runId}`;
      await q`UPDATE channels SET niche = ${decision.strategy.niche}, audience = ${decision.strategy.audience}, updated_at = now() WHERE organization_id = ${input.organizationId} AND channel_id = ${row.channel_id}`;
      return { ...decision, strategy: { ...decision.strategy, strategyId } };
    });
  }

  async getActiveStrategy(organizationId: string, userId: string, channelId: string): Promise<ChannelStrategy | undefined> {
    const strategies = await this.listStrategies(organizationId, userId, channelId);
    return strategies.find(strategy => strategy.status === 'active');
  }

  async listStrategies(organizationId: string, userId: string, channelId: string): Promise<ChannelStrategy[]> {
    return this.db.tx({ organizationId, userId }, async q => {
      const rows = await q<Array<{ organization_id: string; channel_id: string; version: number; niche: string; sub_niche: string; audience: string; source_research_run_id: string; status: 'active' | 'superseded'; approved_at: Date }>>`
        SELECT organization_id, channel_id, version, niche, sub_niche, audience, source_research_run_id, status, approved_at
        FROM saas.channel_strategies WHERE organization_id = ${organizationId} AND channel_id = ${channelId} ORDER BY version DESC`;
      return rows.map(s => channelStrategySchema.parse({ organizationId: s.organization_id, channelId: s.channel_id, version: s.version, niche: s.niche, subNiche: s.sub_niche, audience: s.audience, sourceResearchRunId: s.source_research_run_id, status: s.status, approvedAt: s.approved_at.toISOString() }));
    });
  }
}
