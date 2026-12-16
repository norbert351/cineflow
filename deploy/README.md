# CINEFLOW single-server deployment

This deployment uses two independent Node processes. The API serves Studio, REST and MCP requests. The worker consumes production and image-generation jobs from Redis. PostgreSQL is the durable source of truth. Redis transports work.

## Before deploying

Check disk, RAM and existing services before installing anything:

```bash
df -h
free -h
docker system df
```

Keep generated media and the local storage directory on a persistent volume. Do not put production assets under `/tmp`. Configure PostgreSQL and Redis with persistent storage and backups. If the host is resource-constrained, use managed PostgreSQL and Redis rather than running both beside FFmpeg on the same VM.

## Build and configure

Install Node.js 22, pnpm 11.16.0, FFmpeg and the system packages required by the selected pipeline providers. Create the service account and data directory:

```bash
sudo useradd --system --create-home --home-dir /var/lib/cineflow --shell /usr/sbin/nologin cineflow
sudo install -d -o cineflow -g cineflow -m 0750 /var/lib/cineflow
sudo install -d -o cineflow -g cineflow -m 0750 /var/lib/cineflow/production-work
sudo install -d -o root -g cineflow -m 0750 /etc/cineflow
```

Deploy the repository to `/opt/cineflow`, then build it:

```bash
pnpm install --frozen-lockfile
pnpm build
```

Create `/etc/cineflow/cineflow.env` with mode 0640 and group `cineflow`. At minimum configure:

- `NODE_ENV=production`
- `DATABASE_URL=postgres://...` or the full `CINEFLOW_PG_HOST`, `CINEFLOW_PG_PORT`, `CINEFLOW_PG_DATABASE`, `CINEFLOW_PG_USER` and `CINEFLOW_PG_PASSWORD` set
- `REDIS_URL=redis://...`
- `CINEFLOW_SIGNING_SECRET`, a long random secret that stays stable across restarts
- `CINEFLOW_STORAGE_DIR=/var/lib/cineflow/artifacts`
- `CINEFLOW_PRODUCTION_WORK_DIR=/var/lib/cineflow/production-work`, a persistent directory shared by the worker and API configuration. Keep it across restarts so human-requested revisions can reuse saved assets and plans.
- `CINEFLOW_PUBLIC_URL`, the externally reachable HTTPS base URL
- Provider credentials required by the enabled features, including `BYTEPLUS_API_KEY`, `BYTEPLUS_SEEDREAM_MODEL`, `FAL_KEY` and the configured LLM/research providers

The API and worker must receive the same database, Redis and storage settings. Provider credentials used by image generation must also be present in the worker environment. Keep the environment file out of Git.

## Apply migrations

Use a privileged migration connection for schema changes and a separate non-superuser runtime role for the API and worker. The runtime role must not have SUPERUSER or BYPASSRLS. First apply all migrations using the privileged connection. Then create/grant the runtime role as the database owner:

```sql
CREATE ROLE cineflow_app LOGIN PASSWORD 'replace-with-a-long-random-password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT CONNECT ON DATABASE cineflow TO cineflow_app;
GRANT USAGE ON SCHEMA public, saas TO cineflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, saas TO cineflow_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public, saas TO cineflow_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, saas TO cineflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cineflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA saas GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cineflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO cineflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA saas GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO cineflow_app;
```

Set `MIGRATIONS_DATABASE_URL` to the privileged owner connection before running migrations. After creating the runtime role, set `DATABASE_URL` to the `cineflow_app` connection. Keep both secrets protected. Run the tracked migration runner before starting services:

```bash
sudo -u cineflow env $(grep -v '^#' /etc/cineflow/cineflow.env | xargs) pnpm db:migrate
```

For environments with spaces or special characters in secrets, load the environment with a protected shell script or systemd-compatible environment loader instead of the simple `xargs` example.

## Install and start services

Copy the service units and start both processes:

```bash
sudo cp deploy/systemd/cineflow-api.service /etc/systemd/system/
sudo cp deploy/systemd/cineflow-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cineflow-api cineflow-worker
```

If Node is installed outside `/usr/bin/node`, update `ExecStart` in both units to the path returned by `command -v node`.

## Verify

```bash
systemctl status cineflow-api cineflow-worker
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/readyz
journalctl -u cineflow-api -n 100 --no-pager
journalctl -u cineflow-worker -n 100 --no-pager
```

A successful `/healthz` proves the API process is alive. A successful `/readyz` confirms PostgreSQL and the configured queues can be reached. It does not prove that paid provider credentials work or that a full render has completed.

## Backups and rollback

Back up PostgreSQL and `/var/lib/cineflow` before upgrades. Keep database backups off-host and test a restore. Apply additive migrations before deploying code that depends on them. Do not delete old migration records or edit migrations already applied in production. Keep the previous application build available for rollback, but do not roll back schema changes without a tested down-migration plan.

## Resource note

The worker runs FFmpeg and can use substantial CPU, RAM and disk. Start with worker concurrency 1. Monitor free disk space, memory, queue depth and failed jobs. Increase concurrency only after measuring real render workloads.