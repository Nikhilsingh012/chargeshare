import { app } from './app.js';
import { config } from './config.js';
import { closePool } from './db/pool.js';

const server = app.listen(config.API_PORT, () => {
  console.log(`ChargeShare API listening on http://localhost:${config.API_PORT}`);
});

const shutdown = async (signal: string) => {
  console.log(`Received ${signal}; shutting down.`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));