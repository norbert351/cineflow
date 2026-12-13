import postgres from 'postgres';

const connectionString = process.env.MIGRATIONS_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error('MIGRATIONS_DATABASE_URL or DATABASE_URL is required');

const sql = postgres(connectionString, { max: 1, connect_timeout: 10, application_name: 'cineflow-ci-role-setup' });
try {
  const roles = await sql`SELECT 1 FROM pg_roles WHERE rolname = 'cineflow_app'`;
  if (!roles.length) {
    await sql.unsafe("CREATE ROLE cineflow_app LOGIN PASSWORD 'cineflow_app_2026' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS");
  }
  await sql.unsafe(`
    GRANT CONNECT ON DATABASE cineflow TO cineflow_app;
    GRANT USAGE ON SCHEMA public, saas TO cineflow_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, saas TO cineflow_app;
    GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public, saas TO cineflow_app;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, saas TO cineflow_app;
  `);
  console.log('Configured least-privilege cineflow_app role for integration tests');
} finally {
  await sql.end({ timeout: 5 });
}
