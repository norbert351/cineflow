import { createHash } from 'node:crypto';

/** SHA-256 of a byte buffer. The platform-wide content fingerprint. */
export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Streaming hash helper for downloads that avoids buffering the whole blob. */
export class StreamingSha256 {
  private readonly hash = createHash('sha256');

  update(chunk: Uint8Array): void {
    this.hash.update(chunk);
  }

  digest(): string {
    return this.hash.digest('hex');
  }
}
