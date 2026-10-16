// Entry point for the installed Windows app (My Compass.exe). Starts the server on this computer only, opens the browser,
// and keeps data in the user's profile so it survives reinstalls and upgrades. If My Compass is already running, it just
// opens the browser again.
import express from 'express';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import type { Server } from 'node:http';
import { Db } from './db.ts';
import { createApp } from './app.ts';
import { createProvider } from './mentor/provider.ts';
import { plannerUser } from './context.ts';
import { scheduleRetention } from './retention.ts';

const APP_DIR = dirname(process.execPath);
const DATA_DIR = join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || APP_DIR, 'AppData', 'Local'), 'My Compass');
const WEB_DIR = join(APP_DIR, 'web');
/** MY_COMPASS_PORT starts the search elsewhere, e.g. to test a new build beside a running copy. */
const FIRST_PORT = Number(process.env.MY_COMPASS_PORT) || 3001;

/** MY_COMPASS_NO_BROWSER=1 starts the server without opening a browser (used for testing the package). */
const openBrowser = (url: string) => { if (!process.env.MY_COMPASS_NO_BROWSER) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); };

/** True when a My Compass server already answers on this port. */
async function isMyCompass(port: number) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/me`, { signal: AbortSignal.timeout(1500) });
    return r.ok && 'mentorProvider' in (await r.json());
  } catch { return false; }
}

function listen(app: express.Express, port: number) {
  return new Promise<Server>((ok, fail) => {
    const s = app.listen(port, '127.0.0.1', () => ok(s));
    s.once('error', fail);
  });
}

async function main() {
  mkdirSync(DATA_DIR, { recursive: true });
  // Optional settings (e.g. MENTOR_PROVIDER, ANTHROPIC_API_KEY) live beside the data, not in the program folder.
  const envFile = join(DATA_DIR, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  process.env.CREDENTIAL_KEY_FILE ||= join(DATA_DIR, 'credential.key');

  // Already running? Open it and leave.
  for (let port = FIRST_PORT; port < FIRST_PORT + 10; port++) {
    if (await isMyCompass(port)) { openBrowser(`http://localhost:${port}`); console.log('My Compass is already running; opened it in your browser.'); return; }
  }

  const db = new Db(process.env.DB_FILE || join(DATA_DIR, 'my-compass.db'));
  plannerUser(db);
  scheduleRetention(db);
  const app = createApp(db, await createProvider());
  if (!existsSync(join(WEB_DIR, 'index.html'))) throw new Error(`The app's screens are missing from ${WEB_DIR}. Reinstall My Compass.`);
  app.use(express.static(WEB_DIR));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(WEB_DIR, 'index.html')));

  let server: Server | null = null, port = FIRST_PORT;
  for (; port < FIRST_PORT + 10 && !server; port++) {
    try { server = await listen(app, port); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e; }
  }
  if (!server) throw new Error('No free port between 3001 and 3010.');
  const url = `http://localhost:${port - 1}`;
  console.log(`My Compass is running at ${url}`);
  console.log(`Your data: ${DATA_DIR}`);
  console.log('Keep this window open while you use My Compass. Close it to stop.');
  openBrowser(url);
}

main().catch(e => {
  console.error(`\nMy Compass couldn't start: ${e instanceof Error ? e.message : e}`);
  console.error('Press Ctrl+C to close this window.');
  setInterval(() => {}, 1 << 30); // keep the window open so the message can be read
});
