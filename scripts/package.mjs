// Builds the Windows install package:
//   1. builds the web client (dist/)
//   2. bundles the server (server/desktop.ts) into one CommonJS file with esbuild
//   3. turns it into "My Compass.exe" with Node's single-executable-application support (no Node.js needed to run it)
//   4. compiles installer/my-compass.iss with Inno Setup into release/My-Compass-Setup-<version>.exe
// Usage: npm run package
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { inject } from 'postject';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'build', 'package');
const work = join(root, 'build', 'work');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, shell: cmd.endsWith('.cmd') || cmd === 'npx', ...opts });

rmSync(join(root, 'build'), { recursive: true, force: true });
mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });

console.log('\n[1/4] Building the web client');
run('npx', ['vite', 'build']);
cpSync(join(root, 'dist'), join(out, 'web'), { recursive: true });

console.log('\n[2/4] Bundling the server');
await build({
  entryPoints: [join(root, 'server', 'desktop.ts')],
  bundle: true, platform: 'node', format: 'cjs', target: 'node24',
  outfile: join(work, 'app.cjs'), logLevel: 'warning', legalComments: 'none'
});

console.log('\n[3/4] Creating My Compass.exe');
writeFileSync(join(work, 'sea-config.json'), JSON.stringify({
  main: join(work, 'app.cjs'), output: join(work, 'sea-prep.blob'), disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false
}));
run(process.execPath, ['--experimental-sea-config', join(work, 'sea-config.json')]);
const exe = join(out, 'My Compass.exe');
copyFileSync(process.execPath, exe);
await inject(exe, 'NODE_SEA_BLOB', readFileSync(join(work, 'sea-prep.blob')), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', overwrite: true });
copyFileSync(join(root, 'installer', 'my-compass.ico'), join(out, 'my-compass.ico'));
writeFileSync(join(out, 'README.txt'), [
  'My Compass',
  '',
  'Open "My Compass" from the Start menu or desktop. It starts on this computer and opens in your browser.',
  'Keep its window open while you use it; close the window to stop it.',
  '',
  'Your data is stored in %LOCALAPPDATA%\\My Compass (my-compass.db and credential.key). Back up that folder.',
  'Optional settings, such as the AI mentor, go in %LOCALAPPDATA%\\My Compass\\.env (see .env.example in the source).',
  ''
].join('\r\n'));

console.log('\n[4/4] Building the installer');
const iscc = [process.env.ISCC, join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe', 'C:\\Program Files\\Inno Setup 6\\ISCC.exe'].find(p => p && existsSync(p));
if (!iscc) {
  console.log('Inno Setup was not found, so only the portable folder was built: build/package');
  console.log('Install it with:  winget install JRSoftware.InnoSetup   then run npm run package again.');
} else {
  run(iscc, [`/DAppVersion=${version}`, `/DSourceDir=${out}`, `/O${join(root, 'release')}`, join(root, 'installer', 'my-compass.iss')]);
  console.log(`\nInstaller ready: release/My-Compass-Setup-${version}.exe`);
}
