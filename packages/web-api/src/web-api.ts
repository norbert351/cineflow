import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ArtifactRecord, CreateVideoRequest } from '@cineflow/shared';
import { createVideoRequestSchema, videoResultSchema } from '@cineflow/shared';
import type { AgentBackend } from '@cineflow/agent-api';
import type { ArtifactStorage } from '@cineflow/artifacts';
import { validateArtifactBytes, type ArtifactValidationResult } from '@cineflow/artifacts';

/**
 * Web API (Web access). Session-authenticated routes over the SAME backend
 * the agent uses: no second production engine, no duplicated business
 * logic. A real node:http server adapter mounts the web routes, the agent
 * routes and serves the web-ui static app.
 */

export class WebApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export interface WebSessionStore {
  issue(userId: string): Promise<string>;
  validate(token: string): Promise<{ userId: string; organizationId: string } | undefined>;
}

export interface StudioCommandPort {
  handle(input: { organizationId: string; userId: string; action: string; payload: unknown }): Promise<unknown>;
}

export interface WebApiDependencies {
  sessions: WebSessionStore;
  backend: AgentBackend;
  artifacts: ArtifactStorage;
  studio?: StudioCommandPort;
}

export interface WebUserContext {
  organizationId: string;
  userId: string;
}

export class WebApi {
  constructor(private readonly deps: WebApiDependencies) {}

  async login(userId: string): Promise<{ token: string }> {
    return { token: await this.deps.sessions.issue(userId) };
  }

  private async context(token: string): Promise<WebUserContext> {
    const session = await this.deps.sessions.validate(token);
    if (!session) throw new WebApiError('UNAUTHENTICATED', 'invalid or expired session');
    return { organizationId: session.organizationId, userId: session.userId };
  }

  /** Create a video from a simple, validated user prompt. */
  async createVideo(token: string, input: CreateVideoRequest): Promise<{ productionId: string; status: string }> {
    const ctx = await this.context(token);
    const parsed = createVideoRequestSchema.parse(input);
    const productionId = `prod_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const created = await this.deps.backend.createProduction({
      productionId,
      organizationId: ctx.organizationId,
      channelId: 'default',
      projectId: 'default',
      topic: parsed.topic,
      workflow: parsed.llmProvider === 'ANTHROPIC' ? 'claude' : parsed.llmProvider === 'DEEPSEEK' ? 'deepseek' : parsed.llmProvider === 'OPENAI' ? 'openai' : 'standard',
    });
    return { productionId: created.productionId, status: created.status };
  }

  async getProduction(token: string, productionId: string): Promise<unknown> {
    const ctx = await this.context(token);
    try {
      return await this.deps.backend.getProduction(ctx.organizationId, productionId);
    } catch {
      throw new WebApiError('NOT_FOUND', `production ${productionId} not found`);
    }
  }

  async startProduction(token: string, productionId: string): Promise<unknown> {
    const ctx = await this.context(token);
    return this.deps.backend.startProduction(ctx.organizationId, productionId);
  }

  async getStatus(token: string, productionId: string): Promise<unknown> {
    const ctx = await this.context(token);
    return this.deps.backend.getProduction(ctx.organizationId, productionId);
  }

  /** Reviewable video: draft artifacts are available during AWAITING_APPROVAL
   * and REVISION_REQUIRED. VIDEO_READY is reserved for human-approved output.
   * Every returned video is still checked against its stored bytes. */
  async getResult(token: string, productionId: string): Promise<{ result: unknown }> {
    const ctx = await this.context(token);
    const run = await this.deps.backend.getProduction(ctx.organizationId, productionId) as { run?: { status?: string } };
    const status = (run as { run?: { status?: string } })?.run?.status ?? (run as { status?: string })?.status;
    // AWAITING_APPROVAL allows the human reviewer to preview the render.
    // REVISION_REQUIRED must never expose a result as ready for delivery.
    if (!['VIDEO_READY', 'AWAITING_APPROVAL'].includes(String(status))) {
      throw new WebApiError('NOT_READY', `the production is not ready (status ${status ?? 'unknown'})`, true);
    }
    const videos = (await this.deps.artifacts.listForProduction(ctx.organizationId, productionId)).filter((artifact) => artifact.type === 'VIDEO').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (videos.length === 0) throw new WebApiError('NOT_READY', 'your video is still being made', true);
    const video = videos[0]!;
    const validated = await this.ensureValidated(ctx.organizationId, video);
    if (!validated.record.validated) {
      throw new WebApiError('NOT_READY', `the video artifact failed validation: ${validated.result?.failure ?? 'invalid media file'}`, true);
    }
    const signed = await this.deps.artifacts.signDownloadUrl(ctx.organizationId, video.artifactId);
    const result = videoResultSchema.parse({
      schemaVersion: '1.0.0',
      productionId,
      videoUrl: signed.url,
      downloadRef: `download:${video.artifactId}`,
      format: video.mimeType.includes('mp4') ? 'mp4' : undefined,
      durationSeconds: validated.result?.durationMs ? Math.round(validated.result.durationMs / 1000) : undefined,
      resolution: validated.result?.width && validated.result?.height ? `${validated.result.width}x${validated.result.height}` : undefined,
      artifactId: video.artifactId,
      sha256: validated.result?.sha256,
      validationChecks: validated.result?.checks,
    });
    return { result };
  }

  /**
   * Deterministic validation of the VIDEO artifact bytes: ffprobe readable,
   * non-zero, valid container/streams/resolution/duration/codecs, decodes
   * cleanly. Cached on the record so repeated calls stay cheap.
   */
  private async ensureValidated(
    organizationId: string,
    record: ArtifactRecord,
  ): Promise<{ record: ArtifactRecord; result: ArtifactValidationResult | undefined }> {
    if (record.validated && record.sha256 && record.validation) {
      return { record, result: record.validation as unknown as ArtifactValidationResult };
    }
    try {
      const { bytes } = await this.deps.artifacts.read(organizationId, record.artifactId);
      const result = validateArtifactBytes(bytes, { requireAudio: true, expectedDurationMs: undefined });
      const updated = await this.deps.artifacts.updateValidation(
        organizationId,
        record.artifactId,
        result.valid,
        result.sha256,
        result as unknown as Record<string, unknown>,
      );
      return { record: updated, result };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'validation failed';
      return { record, result: { valid: false, failure: message } as unknown as ArtifactValidationResult };
    }
  }

  /** Resolve a signed download token and return the artifact bytes. */
  async signedDownload(organizationId: string, artifactId: string, expires: string, token: string): Promise<{ record: ArtifactRecord; bytes: Uint8Array } | undefined> {
    const record = await this.deps.artifacts.resolveSignedToken(organizationId, artifactId, token);
    if (!record) return undefined;
    try {
      return await this.deps.artifacts.read(organizationId, artifactId);
    } catch {
      return undefined;
    }
  }

  /** Download artifact bytes for the requesting organization. */
  async downloadArtifact(token: string, artifactId: string): Promise<{ record: ArtifactRecord; bytes: Uint8Array }> {
    const ctx = await this.context(token);
    try {
      return await this.deps.artifacts.read(ctx.organizationId, artifactId);
    } catch {
      throw new WebApiError('NOT_FOUND', `artifact ${artifactId} not found`);
    }
  }

  async dashboard(token: string): Promise<unknown> {
    const ctx = await this.context(token);
    return { organizationId: ctx.organizationId, message: 'see /api/productions' };
  }
  /** Authenticated Studio commands share the same application services. */
  async studioCommand(token: string, action: string, payload: unknown): Promise<unknown> {
    const ctx = await this.context(token);
    if (!this.deps.studio) throw new WebApiError('STUDIO_NOT_CONFIGURED', 'Creative Studio services are not configured', true);
    return this.deps.studio.handle({ organizationId: ctx.organizationId, userId: ctx.userId, action, payload });
  }
}

// ------------------------------------------------------------------- HTTP

export interface ApiRoutes {
  handle(req: IncomingMessage, res: ServerResponse, body: unknown, url: URL): Promise<void>;
}

/** Mount agent + web routes on a real node:http server. */
export function createCineflowServer(
  web: WebApi,
  agentRoutes: ApiRoutes,
  staticDir: string,
): Server {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    let body: unknown;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks).toString('utf8');
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      body = undefined;
    }
    try {
      // Signed artifact download: /v1/artifacts/{org}/{id}/download?expires&token
      // is PUBLIC (no session, no agent key): the signature IS the credential.
      const signedDownload = url.pathname.match(/^\/v1\/artifacts\/([^/]+)\/([^/]+)\/download$/);
      if (signedDownload) {
        const expires = url.searchParams.get('expires') ?? '';
        const token = url.searchParams.get('token') ?? '';
        const served = await web.signedDownload(decodeURIComponent(signedDownload[1]!), signedDownload[2]!, expires, token);
        if (!served) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 'FORBIDDEN', message: 'invalid or expired download token', requestId: 'signed', retryable: false }));
          return;
        }
        res.writeHead(200, {
          'Content-Type': served.record.mimeType || 'video/mp4',
          'Content-Length': served.bytes.byteLength,
          'Content-Disposition': `attachment; filename="${served.record.artifactId}.mp4"`,
          'X-Artifact-Id': served.record.artifactId,
          'X-Artifact-Sha256': served.record.sha256 ?? '',
        });
        res.end(Buffer.from(served.bytes));
        return;
      }
      if (url.pathname.startsWith('/v1/')) {
        await agentRoutes.handle(req, res, body, url);
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        await handleWebRoute(web, req, res, body, url);
        return;
      }
      // Static web app.
      const { readFileSync, existsSync, statSync } = await import('node:fs');
      const { resolve, sep } = await import('node:path');
      const staticRoot = resolve(staticDir);
      const relFile = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
      const resolvedPath = resolve(staticRoot, relFile);
      const withinRoot = resolvedPath === staticRoot || resolvedPath.startsWith(staticRoot + sep);
      if (withinRoot && existsSync(resolvedPath) && statSync(resolvedPath).isFile()) {
        const content = readFileSync(resolvedPath);
        const type = resolvedPath.endsWith('.js') ? 'application/javascript' : resolvedPath.endsWith('.css') ? 'text/css' : 'text/html';
        res.writeHead(200, { 'Content-Type': type });
        res.end(content);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'not found', requestId: 'static', retryable: false }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'internal error';
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'INTERNAL', message, requestId: 'server', retryable: true }));
    }
  });
}

async function handleWebRoute(web: WebApi, req: IncomingMessage, res: ServerResponse, body: unknown, url: URL): Promise<void> {
  const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
  const path = url.pathname;
  const respond = (status: number, payload: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };
  try {
    if (req.method === 'POST' && path === '/api/login') {
      const input = body as { userId: string };
      respond(200, await web.login(input.userId));
      return;
    }
    if (req.method === 'POST' && path === '/api/videos') {
      respond(201, await web.createVideo(token, body as CreateVideoRequest));
      return;
    }
    if (req.method === 'GET' && path === '/api/productions') {
      respond(200, await web.dashboard(token));
      return;
    }
    const match = path.match(/^\/api\/productions\/([^/]+)$/);
    if (match) {
      respond(200, await web.getProduction(token, match[1]!));
      return;
    }
    const start = path.match(/^\/api\/productions\/([^/]+)\/start$/);
    if (req.method === 'POST' && start) {
      respond(200, await web.startProduction(token, start[1]!));
      return;
    }
    const result = path.match(/^\/api\/productions\/([^/]+)\/result$/);
    if (result) {
      respond(200, await web.getResult(token, result[1]!));
      return;
    }
    if (path.startsWith('/api/studio/')) {
      const action = path.slice('/api/studio/'.length);
      if (req.method === 'GET') respond(200, await web.studioCommand(token, action, Object.fromEntries(url.searchParams)));
      else if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') respond(200, await web.studioCommand(token, action, body));
      else respond(405, { code: 'METHOD_NOT_ALLOWED', message: 'method not allowed', requestId: 'web', retryable: false });
      return;
    }
    const download = path.match(/^\/api\/artifacts\/([^/]+)\/download$/);
    if (download) {
      const { record, bytes } = await web.downloadArtifact(token, download[1]!);
      res.writeHead(200, { 'Content-Type': record.mimeType, 'Content-Length': bytes.byteLength, 'Content-Disposition': `attachment; filename="${record.artifactId}.mp4"` });
      res.end(Buffer.from(bytes));
      return;
    }
    respond(404, { code: 'NOT_FOUND', message: `no route for ${req.method} ${path}`, requestId: 'web', retryable: false });
  } catch (error) {
    const code = error instanceof WebApiError ? error.code : 'INTERNAL';
    const message = error instanceof Error ? error.message : 'internal error';
    const retryable = error instanceof WebApiError ? error.retryable : true;
    respond(error instanceof WebApiError ? 400 : 500, { code, message, requestId: 'web', retryable });
  }
}
