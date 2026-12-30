import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const TARGET_PORTS = [5000, 5001, 5173];

function getWindowsPidsByPorts(ports) {
  const pids = new Set();
  try {
    const out = execFileSync('netstat', ['-ano'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes('LISTENING')) continue;
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5) continue;
      const localAddr = parts[1];
      const pid = parseInt(parts[parts.length - 1], 10);
      if (!Number.isInteger(pid) || pid <= 4 || pid === process.pid) continue;
      for (const port of ports) {
        if (localAddr.endsWith(`:${port}`)) {
          pids.add(pid);
        }
      }
    }
  } catch {
    // Ignore if netstat is unavailable
  }
  return pids;
}

function getWindowsProjectNodePids(projectDir) {
  const pids = new Set();
  const normalizedDir = projectDir.replace(/'/g, "''");
  const psScript = [
    "Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\"",
    '| Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains(\'' + normalizedDir.toLowerCase() + '\') }',
    '| ForEach-Object { $_.ProcessId }'
  ].join(' ');

  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', psScript], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of out.split(/\r?\n/)) {
      const pid = parseInt(line.trim(), 10);
      if (Number.isInteger(pid) && pid > 4 && pid !== process.pid) {
        pids.add(pid);
      }
    }
  } catch {
    // Ignore if PowerShell query fails
  }
  return pids;
}

function getPosixPidsByPorts(ports) {
  const pids = new Set();
  for (const port of ports) {
    try {
      const out = execFileSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      for (const line of out.split(/\r?\n/)) {
        const pid = parseInt(line.trim(), 10);
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
          pids.add(pid);
        }
      }
    } catch {
      // No listener on this port or lsof unavailable
    }
  }
  return pids;
}

function stopPid(pid) {
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: ['ignore', 'ignore', 'ignore']
    });
  } else {
    process.kill(pid, 'SIGTERM');
  }
}

console.log('======================================================');
console.log(' Stopping Marketplace Platform Services               ');
console.log('======================================================');

const pidsToStop = new Set();

if (process.platform === 'win32') {
  for (const pid of getWindowsProjectNodePids(rootDir)) pidsToStop.add(pid);
  for (const pid of getWindowsPidsByPorts(TARGET_PORTS)) pidsToStop.add(pid);
} else {
  for (const pid of getPosixPidsByPorts(TARGET_PORTS)) pidsToStop.add(pid);
}

if (pidsToStop.size === 0) {
  console.log('[STOP] No running Marketplace services found (ports 5000, 5001, 5173 are free).');
  process.exit(0);
}

let stoppedCount = 0;
for (const pid of pidsToStop) {
  try {
    stopPid(pid);
    stoppedCount++;
    console.log(`[STOP] Stopped process PID ${pid}`);
  } catch {
    // Process may have already exited as part of a parent process tree (/T)
  }
}

const remaining = process.platform === 'win32'
  ? getWindowsPidsByPorts(TARGET_PORTS)
  : getPosixPidsByPorts(TARGET_PORTS);

if (remaining.size > 0) {
  console.warn(`[STOP] Warning: Some processes are still listening on ports 5000/5001/5173: ${[...remaining].join(', ')}`);
  process.exit(1);
}

console.log(`[STOP] Done. All Marketplace services stopped cleanly (${stoppedCount} process tree(s) terminated).`);
