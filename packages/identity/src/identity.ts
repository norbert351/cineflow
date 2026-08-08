import { createHash, randomBytes } from 'node:crypto';
import type { AccountStatus, SaasSession, SaasUser } from '@cineflow/shared';
import { saasSessionSchema, saasUserSchema } from '@cineflow/shared';

/**
 * Identity (Phase 15). Users, account status and sessions. Session tokens
 * are returned exactly once; only their SHA-256 hashes are stored, so a
 * leaked database never exposes usable tokens.
 */

export interface UserStore {
  create(user: SaasUser): Promise<SaasUser>;
  get(userId: string): Promise<SaasUser | undefined>;
  getByEmail(email: string): Promise<SaasUser | undefined>;
  setStatus(userId: string, status: AccountStatus): Promise<SaasUser>;
}

export class InMemoryUserStore implements UserStore {
  private readonly users = new Map<string, SaasUser>();
  private readonly byEmail = new Map<string, string>();

  async create(user: SaasUser): Promise<SaasUser> {
    if (this.users.has(user.userId) || this.byEmail.has(user.email)) {
      throw new Error(`user already exists: ${user.email}`);
    }
    const parsed = saasUserSchema.parse(user);
    this.users.set(parsed.userId, structuredClone(parsed));
    this.byEmail.set(parsed.email, parsed.userId);
    return structuredClone(parsed);
  }

  async get(userId: string): Promise<SaasUser | undefined> {
    const user = this.users.get(userId);
    return user ? structuredClone(user) : undefined;
  }

  async getByEmail(email: string): Promise<SaasUser | undefined> {
    const userId = this.byEmail.get(email);
    return userId ? this.get(userId) : undefined;
  }

  async setStatus(userId: string, status: AccountStatus): Promise<SaasUser> {
    const existing = this.users.get(userId);
    if (!existing) throw new Error(`unknown user ${userId}`);
    const updated = saasUserSchema.parse({ ...existing, accountStatus: status });
    this.users.set(userId, updated);
    return structuredClone(updated);
  }
}

export interface SessionStore {
  issue(userId: string, ttlMs?: number): Promise<{ token: string; session: SaasSession }>;
  validate(token: string): Promise<SaasUser | undefined>;
  revoke(token: string): Promise<void>;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, SaasSession>();
  private readonly tokenHashes = new Map<string, string>();
  private readonly userStore: UserStore;

  constructor(userStore: UserStore) {
    this.userStore = userStore;
  }

  async issue(userId: string, ttlMs = SESSION_TTL_MS): Promise<{ token: string; session: SaasSession }> {
    const user = await this.userStore.get(userId);
    if (!user) throw new Error(`unknown user ${userId}`);
    if (user.accountStatus !== 'ACTIVE') throw new Error(`account ${userId} is ${user.accountStatus}`);
    const token = randomBytes(32).toString('hex');
    const sessionId = randomBytes(12).toString('hex');
    const now = new Date();
    const session = saasSessionSchema.parse({
      schemaVersion: '1.0.0',
      sessionId,
      userId,
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      revoked: false,
    });
    this.tokenHashes.set(hashToken(token), sessionId);
    this.sessions.set(sessionId, session);
    return { token, session: structuredClone(session) };
  }

  async validate(token: string): Promise<SaasUser | undefined> {
    const sessionId = this.tokenHashes.get(hashToken(token));
    if (!sessionId) return undefined;
    const session = this.sessions.get(sessionId);
    if (!session || session.revoked) return undefined;
    if (new Date(session.expiresAt) < new Date()) return undefined;
    return this.userStore.get(session.userId);
  }

  async revoke(token: string): Promise<void> {
    const sessionId = this.tokenHashes.get(hashToken(token));
    if (!sessionId) return;
    const session = this.sessions.get(sessionId);
    if (session) this.sessions.set(sessionId, { ...session, revoked: true });
  }
}
