import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { InMemorySessionStore, InMemoryUserStore } from './identity.js';

const iso = '2026-08-01T10:00:00Z';

function user(userId: string, email: string) {
  return { schemaVersion: '1.0.0', userId, email, displayName: email.split('@')[0]!, accountStatus: 'ACTIVE' as const, createdAt: iso };
}

describe('identity', () => {
  it('creates users and rejects duplicates', async () => {
    const store = new InMemoryUserStore();
    await store.create(user('u1', 'a@example.com'));
    await expect(store.create(user('u1', 'a@example.com'))).rejects.toThrow(/already exists/);
    await expect(store.create(user('u2', 'a@example.com'))).rejects.toThrow(/already exists/);
    expect((await store.get('u1'))?.email).toBe('a@example.com');
  });

  it('issues and validates sessions, returning the token exactly once', async () => {
    const users = new InMemoryUserStore();
    await users.create(user('u1', 'a@example.com'));
    const sessions = new InMemorySessionStore(users);
    const { token, session } = await sessions.issue('u1');
    expect(session.userId).toBe('u1');
    expect((await sessions.validate(token))?.userId).toBe('u1');
    expect((await sessions.validate('wrong-token'))).toBeUndefined();
  });

  it('rejects sessions for disabled accounts and expired sessions', async () => {
    const users = new InMemoryUserStore();
    await users.create(user('u1', 'a@example.com'));
    await users.setStatus('u1', 'DISABLED');
    const sessions = new InMemorySessionStore(users);
    await expect(sessions.issue('u1')).rejects.toThrow(/DISABLED/);
    await users.setStatus('u1', 'ACTIVE');
    const { token } = await sessions.issue('u1', 1);
    // The stored session is expired by construction with ttl 1ms.
    const sessionId = await sessions['tokenHashes'].get(createHash('sha256').update(token).digest('hex'));
    const session = sessions['sessions'].get(sessionId!)!;
    sessions['sessions'].set(sessionId!, { ...session, expiresAt: '2020-01-01T00:00:00Z' });
    expect(await sessions.validate(token)).toBeUndefined();
  });

  it('revokes sessions', async () => {
    const users = new InMemoryUserStore();
    await users.create(user('u1', 'a@example.com'));
    const sessions = new InMemorySessionStore(users);
    const { token } = await sessions.issue('u1');
    await sessions.revoke(token);
    expect(await sessions.validate(token)).toBeUndefined();
  });
});
