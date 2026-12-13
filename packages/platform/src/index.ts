/**
 * @cineflow/platform — persistent Supabase-compatible platform layer.
 *
 * Postgres-backed repositories implementing the Phase 15 store interfaces,
 * the artifact store with HMAC signed URLs, and the shared ProductionService
 * used by BOTH the Web API and the Agent API.
 */
export { Database, type DbConfig, type TenantContext, type Query } from './db.js';
export { PostgresRepositories } from './repositories.js';
export { ArtifactStore, generateSigningSecret, type ArtifactRecord, type SignedUrl } from './artifacts.js';
export { ProductionService, ProductionServiceError, type ProductionRequest } from './production-service.js';
export { PostgresAgentKeyStore, generateAgentKey } from './agent-keys.js';

export { ProjectAssetStore, validateAssetSourceUrl, type ProjectAssetInput, type ProjectAssetRecord } from './project-assets.js';
