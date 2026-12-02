import { createApp } from './app.js';
import { closeDb, env } from './config.js';

const port = Number(env('PORT', '3005'));
// Default hanya komputer ini. Docker: HOST=0.0.0.0 (diset di Dockerfile).
const host = env('HOST', '127.0.0.1');

const server = createApp().listen(port, host, () => {
  console.log(`[server] WFM Medika mendengarkan di ${host}:${port}`);
});

const shutdown = () => {
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
