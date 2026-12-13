import { randomUUID } from 'node:crypto';

function iso(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function imageFromRow(row) {
  const input = row.input ?? {};
  const result = row.result ?? {};
  return {
    jobId: row.job_id,
    organizationId: row.organization_id,
    projectId: input.projectId ?? '',
    createdBy: input.createdBy ?? '',
    idempotencyKey: input.clientIdempotencyKey ?? row.idempotency_key.replace(/^image:/, ''),
    provider: row.provider,
    model: row.model,
    request: input.request ?? {},
    status: row.status,
    estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
    ...(row.actual_cost_usd !== null ? { actualCostUsd: Number(row.actual_cost_usd) } : {}),
    ...(result.output ? { output: result.output } : {}),
    ...(row.error ? { error: row.error } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.completed_at ? { completedAt: iso(row.completed_at) } : {}),
  };
}

function videoFromRow(row) {
  const input = row.input ?? {};
  return {
    jobId: row.job_id,
    organizationId: row.organization_id,
    projectId: input.projectId ?? '',
    createdBy: input.createdBy ?? '',
    idempotencyKey: input.clientIdempotencyKey ?? row.idempotency_key.replace(/^video:/, ''),
    provider: row.provider,
    model: row.model,
    request: input.request ?? {},
    status: row.status,
    estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
    ...(input.usageRecorded !== undefined ? { usageRecorded: input.usageRecorded } : {}),
    ...(input.providerJob ? { providerJob: input.providerJob } : {}),
    ...(row.error ? { error: row.error } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.completed_at ? { completedAt: iso(row.completed_at) } : {}),
  };
}

export class PostgresImageGenerationStore {
  constructor(db) { this.db = db; }

  async create(input) {
    const jobId = 'img_' + randomUUID().replaceAll('-', '');
    const now = new Date().toISOString();
    const payload = {
      projectId: input.projectId,
      createdBy: input.createdBy,
      clientIdempotencyKey: input.idempotencyKey,
      request: input.request,
    };
    const rows = await this.db.tx({ organizationId: input.organizationId }, async (q) => {
      const inserted = await q`
        INSERT INTO saas.generation_jobs
          (job_id, organization_id, project_id, idempotency_key, provider, model, mode, status, input,
           estimated_cost_usd, reserved_cost_usd, created_by, created_at, updated_at)
        VALUES
          (${jobId}, ${input.organizationId}, ${input.projectId}, ${'image:' + input.idempotencyKey},
           ${input.provider}, ${input.model}, 'image', 'queued', ${JSON.stringify(payload)}::jsonb,
           ${input.estimatedCostUsd}, ${input.estimatedCostUsd}, ${input.createdBy}, ${now}, ${now})
        ON CONFLICT (organization_id, idempotency_key) DO NOTHING
        RETURNING *
      `;
      if (inserted[0]) {
        await q`INSERT INTO saas.usage_reservations (organization_id, job_id, reserved_usd, status)
          VALUES (${input.organizationId}, ${jobId}, ${input.estimatedCostUsd}, 'reserved')`;
        return { row: inserted[0], replayed: false };
      }
      const existing = await q`
        SELECT * FROM saas.generation_jobs
        WHERE organization_id = ${input.organizationId} AND idempotency_key = ${'image:' + input.idempotencyKey}
      `;
      if (!existing[0]) throw new Error('image generation idempotency record could not be loaded');
      return { row: existing[0], replayed: true };
    });
    return { job: imageFromRow(rows.row), replayed: rows.replayed };
  }

  async get(organizationId, jobId) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      SELECT * FROM saas.generation_jobs
      WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode = 'image'
    `);
    return rows[0] ? imageFromRow(rows[0]) : undefined;
  }

  async findByIdempotency(organizationId, idempotencyKey) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      SELECT * FROM saas.generation_jobs
      WHERE organization_id = ${organizationId} AND idempotency_key = ${'image:' + idempotencyKey}
    `);
    return rows[0] ? imageFromRow(rows[0]) : undefined;
  }

  async list(organizationId, projectId) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      SELECT * FROM saas.generation_jobs
      WHERE organization_id = ${organizationId} AND mode = 'image'
        AND (${projectId ?? null}::text IS NULL OR project_id = ${projectId ?? null})
      ORDER BY created_at DESC
    `);
    return rows.map(imageFromRow);
  }

  async claim(organizationId, jobId) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      UPDATE saas.generation_jobs
      SET status = 'running', error = NULL, attempt_count = attempt_count + 1, started_at = COALESCE(started_at, now()),
          lease_owner = 'image-worker', lease_expires_at = now() + interval '10 minutes',
          last_heartbeat_at = now(), updated_at = now()
      WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode = 'image' AND status = 'queued'
      RETURNING job_id
    `);
    return rows.length > 0;
  }

  async complete(organizationId, jobId, output, actualCostUsd) {
    const rows = await this.db.tx({ organizationId }, async (q) => {
      const updated = await q`
        UPDATE saas.generation_jobs
        SET status = 'succeeded', result = ${JSON.stringify({ output })}::jsonb,
            actual_cost_usd = ${actualCostUsd ?? null}, completed_at = now(), updated_at = now(),
            lease_owner = NULL, lease_expires_at = NULL
        WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode = 'image'
          AND status = 'running'
        RETURNING *
      `;
      if (updated[0]) {
        await q`UPDATE saas.usage_reservations
          SET settled_usd = COALESCE(${actualCostUsd ?? null}, ${updated[0].estimated_cost_usd}), status = 'settled', settled_at = now()
          WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND status = 'reserved'`;
      }
      return updated;
    });
    if (rows[0]) return imageFromRow(rows[0]);
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('image generation job not found');
    return current;
  }

  async fail(organizationId, jobId, error) {
    const rows = await this.db.tx({ organizationId }, async (q) => {
      const updated = await q`
        UPDATE saas.generation_jobs
        SET status = 'failed', error = ${JSON.stringify(error)}::jsonb,
            completed_at = now(), updated_at = now(), lease_owner = NULL, lease_expires_at = NULL
        WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode = 'image'
          AND status = 'running'
        RETURNING *
      `;
      if (updated[0]) await q`UPDATE saas.usage_reservations SET settled_usd = 0, status = 'released', settled_at = now()
        WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND status = 'reserved'`;
      return updated;
    });
    if (rows[0]) return imageFromRow(rows[0]);
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('image generation job not found');
    return current;
  }

  async retry(organizationId, jobId, error) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      UPDATE saas.generation_jobs
      SET status = 'queued', error = ${JSON.stringify(error)}::jsonb, updated_at = now(),
          lease_owner = NULL, lease_expires_at = NULL
      WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode = 'image'
        AND status = 'running'
      RETURNING *
    `);
    if (rows[0]) return imageFromRow(rows[0]);
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('image generation job not found');
    return current;
  }

  async attachAsset(organizationId, jobId, assetId) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      UPDATE saas.generation_jobs
      SET result = jsonb_set(COALESCE(result, '{}'::jsonb), '{output,assetId}', to_jsonb(${assetId}::text), true),
          updated_at = now()
      WHERE organization_id = ${organizationId} AND job_id = ${jobId}
        AND mode = 'image' AND status = 'succeeded' AND result ? 'output'
      RETURNING *
    `);
    if (rows[0]) return imageFromRow(rows[0]);
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('image generation job not found');
    if (current.status !== 'succeeded') throw new Error('asset can only be attached to a succeeded image job');
    return current;
  }

  async cancel(organizationId, jobId) {
    const rows = await this.db.tx({ organizationId }, async (q) => {
      const updated = await q`
        UPDATE saas.generation_jobs
        SET status = 'cancelled', completed_at = now(), updated_at = now(),
            lease_owner = NULL, lease_expires_at = NULL
        WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode = 'image'
          AND status IN ('queued', 'running')
        RETURNING *
      `;
      if (updated[0]) await q`UPDATE saas.usage_reservations SET settled_usd = 0, status = 'released', settled_at = now()
        WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND status = 'reserved'`;
      return updated;
    });
    if (rows[0]) return imageFromRow(rows[0]);
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('image generation job not found');
    return current;
  }
}

export class PostgresVideoGenerationStore {
  constructor(db) { this.db = db; }

  async create(input) {
    const jobId = 'vid_' + randomUUID().replaceAll('-', '');
    const now = new Date().toISOString();
    const payload = {
      projectId: input.projectId,
      createdBy: input.createdBy,
      clientIdempotencyKey: input.idempotencyKey,
      request: input.request,
      usageRecorded: false,
    };
    const mode = input.request.mode;
    const rows = await this.db.tx({ organizationId: input.organizationId }, async (q) => {
      const inserted = await q`
        INSERT INTO saas.generation_jobs
          (job_id, organization_id, project_id, idempotency_key, provider, model, mode, status, input,
           estimated_cost_usd, reserved_cost_usd, created_by, created_at, updated_at)
        VALUES
          (${jobId}, ${input.organizationId}, ${input.projectId}, ${'video:' + input.idempotencyKey},
           ${input.provider}, ${input.model}, ${mode}, 'submitting', ${JSON.stringify(payload)}::jsonb,
           ${input.estimatedCostUsd}, ${input.estimatedCostUsd}, ${input.createdBy}, ${now}, ${now})
        ON CONFLICT (organization_id, idempotency_key) DO NOTHING
        RETURNING *
      `;
      if (inserted[0]) {
        await q`INSERT INTO saas.usage_reservations (organization_id, job_id, reserved_usd, status)
          VALUES (${input.organizationId}, ${jobId}, ${input.estimatedCostUsd}, 'reserved')`;
        return { row: inserted[0], replayed: false };
      }
      const existing = await q`
        SELECT * FROM saas.generation_jobs
        WHERE organization_id = ${input.organizationId} AND idempotency_key = ${'video:' + input.idempotencyKey}
      `;
      if (!existing[0]) throw new Error('video generation idempotency record could not be loaded');
      return { row: existing[0], replayed: true };
    });
    return { job: videoFromRow(rows.row), replayed: rows.replayed };
  }

  async get(organizationId, jobId) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      SELECT * FROM saas.generation_jobs
      WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode <> 'image'
    `);
    return rows[0] ? videoFromRow(rows[0]) : undefined;
  }

  async findByIdempotency(organizationId, idempotencyKey) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      SELECT * FROM saas.generation_jobs
      WHERE organization_id = ${organizationId} AND idempotency_key = ${'video:' + idempotencyKey}
    `);
    return rows[0] ? videoFromRow(rows[0]) : undefined;
  }

  async list(organizationId, projectId) {
    const rows = await this.db.tx({ organizationId }, (q) => q`
      SELECT * FROM saas.generation_jobs
      WHERE organization_id = ${organizationId} AND mode <> 'image'
        AND (${projectId ?? null}::text IS NULL OR project_id = ${projectId ?? null})
      ORDER BY created_at DESC
    `);
    return rows.map(videoFromRow);
  }

  async update(organizationId, jobId, patch) {
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('video generation job not found');
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    const input = {
      projectId: next.projectId,
      createdBy: next.createdBy,
      clientIdempotencyKey: next.idempotencyKey,
      request: next.request,
      usageRecorded: next.usageRecorded ?? false,
      ...(next.providerJob ? { providerJob: next.providerJob } : {}),
    };
    const terminal = ['succeeded', 'failed', 'cancelled'].includes(next.status);
    const rows = await this.db.tx({ organizationId }, async (q) => {
      const updated = await q`
        UPDATE saas.generation_jobs
        SET status = ${next.status}, input = ${JSON.stringify(input)}::jsonb,
            provider_job_id = ${next.providerJob?.providerJobId ?? null},
            provider_status_url = ${next.providerJob?.statusUrl ?? null},
            provider_cancel_url = ${next.providerJob?.cancelUrl ?? null},
            estimated_cost_usd = ${next.estimatedCostUsd},
            error = ${next.error ? JSON.stringify(next.error) : null}::jsonb,
            completed_at = ${terminal ? next.completedAt ?? new Date().toISOString() : null},
            updated_at = now()
        WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND mode <> 'image'
        RETURNING *
      `;
      if (updated[0] && terminal) {
        const settled = next.status === 'succeeded';
        await q`UPDATE saas.usage_reservations
          SET settled_usd = CASE WHEN ${settled} THEN ${next.estimatedCostUsd} ELSE 0 END,
              status = CASE WHEN ${settled} THEN 'settled' ELSE 'released' END, settled_at = now()
          WHERE organization_id = ${organizationId} AND job_id = ${jobId} AND status = 'reserved'`;
      }
      return updated;
    });
    if (!rows[0]) throw new Error('video generation job not found');
    return videoFromRow(rows[0]);
  }
}
