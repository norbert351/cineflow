import { S3Client } from '@aws-sdk/client-s3';
import { S3StorageDriver } from './s3.js';

/**
 * Cloudflare R2 driver. R2 speaks the S3 API with an endpoint derived from
 * the account id and a region of "auto". Same driver, different wiring.
 */
export class R2StorageDriver extends S3StorageDriver {
  constructor(
    bucket: string,
    config: {
      accountId: string;
      accessKeyId: string;
      secretAccessKey: string;
      keyPrefix?: string;
    },
    client?: S3Client,
  ) {
    super(
      bucket,
      {
        region: 'auto',
        endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
        keyPrefix: config.keyPrefix,
      },
      client,
    );
    this.setDriverName('r2');
  }
}
