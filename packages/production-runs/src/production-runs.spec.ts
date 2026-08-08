import { describe, expect, it } from 'vitest';
import { ConcurrentTransitionError, IllegalTransitionError, InMemoryProductionRunStore, ProductionRunService, type WorkflowCommandPort } from './runs.js';

function mockWorkflow(log: string[]): WorkflowCommandPort {
  return {
    async start() { log.push('start'); },
    async pause() { log.push('pause'); },
    async resume() { log.push('resume'); },
    async cancel() { log.push('cancel'); },
    async retry() { log.push('retry'); },
  };
}

async function setup() {
  const store = new InMemoryProductionRunStore();
  const log: string[] = [];
  const service = new ProductionRunService(store, mockWorkflow(log), { stages: ['research', 'qa', 'publishing'] });
  const run = await service.create({ productionId: 'pr1', organizationId: 'org1', channelId: 'c1', projectId: 'p1', topic: 'bioluminescence', workflow: 'default', tenantOwner: 'org1' });
  return { store, service, log, run };
}

describe('production runs', () => {
  it('walks the legal lifecycle to PUBLISHED', async () => {
    const { service, run } = await setup();
    const started = await service.start('org1', run.productionId);
    expect(started.status).toBe('RUNNING');
    const paused = await service.pause('org1', run.productionId);
    expect(paused.status).toBe('PAUSED');
    const resumed = await service.resume('org1', run.productionId);
    expect(resumed.status).toBe('RUNNING');
    const awaiting = await service.awaitApproval('org1', run.productionId, 'qa');
    expect(awaiting.status).toBe('AWAITING_APPROVAL');
    const approved = await service.decideApproval('org1', run.productionId, 'APPROVED', 'APPROVED');
    expect(approved.status).toBe('APPROVED');
    await service.advance('org1', run.productionId, 'RENDERING');
    await service.advance('org1', run.productionId, 'QUALITY_CHECK');
    await service.advance('org1', run.productionId, 'READY_TO_PUBLISH');
    await service.advance('org1', run.productionId, 'PUBLISHING');
    const published = await service.advance('org1', run.productionId, 'PUBLISHED');
    expect(published.status).toBe('PUBLISHED');
    expect(published.completedAt).toBeDefined();
  });

  it('forbids illegal transitions', async () => {
    const { service, run } = await setup();
    await expect(service.pause('org1', run.productionId)).rejects.toThrow(IllegalTransitionError);
    await expect(service.decideApproval('org1', run.productionId, 'APPROVED', 'PUBLISHED')).rejects.toThrow(IllegalTransitionError);
  });

  it('retries failed runs through the workflow port', async () => {
    const { service, log, run } = await setup();
    await service.start('org1', run.productionId);
    await service.fail('org1', run.productionId, 'render exploded');
    const retried = await service.retry('org1', run.productionId);
    expect(retried.status).toBe('RUNNING');
    expect(log).toContain('retry');
  });

  it('resolves concurrent transitions with compare-and-set', async () => {
    const { service, store, run } = await setup();
    const first = await service.start('org1', run.productionId);
    // Simulate a stale actor trying to start again from DRAFT.
    const stale = await store.get('org1', run.productionId);
    await expect(store.updateIfStatus('org1', run.productionId, 'DRAFT', stale!)).rejects.toThrow(ConcurrentTransitionError);
    expect(first.status).toBe('RUNNING');
  });

  it('tracks stage bookkeeping', async () => {
    const { service, run } = await setup();
    await service.updateStage('org1', run.productionId, 'research', { status: 'COMPLETED', attempts: 1 });
    const updated = await service.get('org1', run.productionId);
    expect(updated.stages.find((s) => s.stage === 'research')?.status).toBe('COMPLETED');
  });
});
