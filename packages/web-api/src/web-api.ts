import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ArtifactRecord, CreateVideoRequest } from '@cineflow/shared';
import { createVideoRequestSchema, videoResultSchema } from '@cineflow/shared';
import type { AgentBackend } from '@cineflow/agent-api';
import type { ArtifactStorage } from '@cineflow/artifacts';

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

export interface WebApiDependencies {
  sessions: WebSessionStore;
  backend: AgentBackend;
  artifacts: ArtifactStorage;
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
      workflow: parsed.llmProvider === 'ANTHROPIC' ? 'claude' : 'default',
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

  /** Finished video: player URL, download reference, metadata. */
  async getResult(token: string, productionId: string): Promise<{ result: unknown }> {
    const ctx = await this.context(token);
    const videos = (await this.deps.artifacts.listForProduction(ctx.organizationId, productionId)).filter((artifact) => artifact.type === 'VIDEO');
    if (videos.length === 0) throw new WebApiError('NOT_READY', 'your video is still being made', true);
    const video = videos[0]!;
    const signed = await this.deps.artifacts.signDownloadUrl(ctx.organizationId, video.artifactId);
    const result = videoResultSchema.parse({
      schemaVersion: '1.0.0',
      productionId,
      videoUrl: signed.url,
      downloadRef: `download:${video.artifactId}`,
      format: video.mimeType.includes('mp4') ? 'mp4' : undefined,
    });
    return { result };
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
      if (url.pathname.startsWith('/v1/')) {
        await agentRoutes.handle(req, res, body, url);
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        await handleWebRoute(web, req, res, body, url);
        return;
      }
      // Static web app.
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const { readFileSync, existsSync } = await import('node:fs');
      const path = `${staticDir}/${file}`;
      if (existsSync(path)) {
        const content = readFileSync(path);
        const type = file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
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
