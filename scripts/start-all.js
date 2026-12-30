import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const services = [
  {
    name: 'EXT',
    dir: path.join(rootDir, 'external-service'),
    script: path.join('src', 'server.js')
  },
  {
    name: 'API',
    dir: path.join(rootDir, 'backend'),
    script: path.join('src', 'server.js')
  },
  {
    name: 'WEB',
    dir: path.join(rootDir, 'frontend'),
    script: path.join('node_modules', 'vite', 'bin', 'vite.js')
  }
];

// Verify dependencies are installed
const missingDeps = services.filter((s) => !fs.existsSync(path.join(s.dir, 'node_modules')));
if (missingDeps.length > 0) {
  console.error(
    `[LAUNCHER] Missing node_modules in: ${missingDeps.map((s) => path.basename(s.dir)).join(', ')}`
  );
  console.error('[LAUNCHER] Run "npm run install:all" first.');
  process.exit(1);
}

// Auto-seed database if missing on first run
const dbPath = path.join(rootDir, 'backend', 'data', 'marketplace.sqlite');
if (!fs.existsSync(dbPath)) {
  console.log('[LAUNCHER] Database not found. Seeding initial data (520 products, 110 orders)...');
  const seedResult = spawnSync(process.execPath, [path.join('src', 'scripts', 'seed.js')], {
    cwd: path.join(rootDir, 'backend'),
    stdio: 'inherit'
  });
  if (seedResult.status !== 0) {
    console.error('[LAUNCHER] Database seed failed.');
    process.exit(seedResult.status ?? 1);
  }
}

console.log('======================================================');
console.log(' Starting Marketplace Platform (Single-Terminal Mode) ');
console.log('======================================================');
console.log(' Frontend SPA:     http://localhost:5173');
console.log(' Backend REST API: http://localhost:5000/api/health');
console.log(' External Service: http://localhost:5001/health');
console.log(' Press Ctrl+C to stop all services.');
console.log('======================================================\n');

const children = [];
let shuttingDown = false;

function pipeWithPrefix(stream, label, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim().length > 0) {
        target.write(`[${label}] ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.trim().length > 0) {
      target.write(`[${label}] ${buffer}\n`);
    }
  });
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[LAUNCHER] Stopping all services...');

  for (const child of children) {
    if (!child.killed && child.exitCode === null) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore kill errors on already-exited processes
      }
    }
  }

  setTimeout(() => {
    for (const child of children) {
      if (child.exitCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      }
    }
    process.exit(exitCode);
  }, 500).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

for (const svc of services) {
  const child = spawn(process.execPath, [svc.script], {
    cwd: svc.dir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env
  });

  pipeWithPrefix(child.stdout, svc.name, process.stdout);
  pipeWithPrefix(child.stderr, svc.name, process.stderr);

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[LAUNCHER] ${svc.name} exited unexpectedly (code=${code}, signal=${signal}).`);
      shutdown(code || 1);
    }
  });

  children.push(child);
}
