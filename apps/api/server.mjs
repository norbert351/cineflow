#!/usr/bin/env node
/**
 * Compatibility entry point. All HTTP, Studio and MCP routes are composed
 * by server.ts so there is one API implementation and one production service.
 */
import { startServer } from './server.ts';

const port = Number(process.env.CINEFLOW_PORT ?? process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('CINEFLOW_PORT must be a valid TCP port');
}
startServer(port);
