import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Db } from './db.ts';
import { createApp } from './app.ts';
import { createProvider } from './mentor/provider.ts';
import { plannerUser } from './context.ts';
import { scheduleRetention } from './retention.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
else console.log('[my-compass] no .env file; using defaults (see .env.example)');

// --db <file> overrides DB_FILE (used by npm run dev:demo).
const argDb = process.argv.indexOf('--db');
const db = new Db(argDb > -1 ? process.argv[argDb + 1] : process.env.DB_FILE || 'data/my-compass.db');
plannerUser(db);
scheduleRetention(db); // US-003: daily deletion of records older than 7 years
const provider = await createProvider();
const app = createApp(db, provider);

// Serve the built client in production (npm run build && npm start).
const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}

const port = Number(process.env.API_PORT || 3101);
app.listen(port, '127.0.0.1', () => console.log(`[my-compass] API on http://localhost:${port} · mentor: ${provider.name}`));
