// Obsidian Prism — Detached Offline Archive Worker Launcher (macOS launchd GUI-domain isolation + POSIX/Win32 fallback)
// On macOS, spawning a child with detached:true from inside Antigravity.app / sidecar_sdk keeps it inside the host's
// launchd application.* job, so launchd kills the worker right after HOST_EXITED before settleMs/archive completes.
// Bootstrapping a transient one-shot job into gui/<uid> isolates the worker under PID 1 without touching ~/Library/LaunchAgents.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

export const LAUNCHD_ARCHIVE_LABEL_PREFIX = 'com.obsidianprism.archive-task.';
export const LAUNCHD_ARCHIVE_LABEL_RE = /^com\.obsidianprism\.archive-task\.[a-f0-9]{12}$/;
export const LAUNCHD_ARCHIVE_PLIST_RE = /^\.archive-launchd-([a-f0-9]{12})\.plist$/;
export const LAUNCHD_ARCHIVE_LABEL_ENV = 'PRISM_ARCHIVE_LAUNCHD_LABEL';
export const LAUNCHD_ARCHIVE_PLIST_ENV = 'PRISM_ARCHIVE_LAUNCHD_PLIST';
const STALE_PLIST_MAX_AGE_MS = 10 * 60 * 1000;
const CURATED_ENV_KEYS = Object.freeze([
  'HOME',
  'PATH',
  'TMPDIR',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'GOMEMLIMIT',
]);

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveNumericUid(getUidFn) {
  const fn = typeof getUidFn === 'function' ? getUidFn : typeof process.getuid === 'function' ? () => process.getuid() : null;
  if (!fn) return -1;
  try {
    const uid = Number(fn());
    return Number.isInteger(uid) && uid >= 0 ? uid : -1;
  } catch {
    return -1;
  }
}

export function buildLaunchdTaskPlist({ label, programArgs, workingDirectory, env = {} }) {
  if (!LAUNCHD_ARCHIVE_LABEL_RE.test(String(label || ''))) {
    throw new Error(`Invalid launchd archive label: ${label}`);
  }
  if (!Array.isArray(programArgs) || programArgs.length === 0) {
    throw new Error('ProgramArguments must be a non-empty array');
  }
  const argsXml = programArgs.map((arg) => `    <string>${escapeXml(arg)}</string>`).join('\n');
  const envEntries = [];
  for (const [k, v] of Object.entries(env || {})) {
    if (typeof v !== 'string' || !v) continue;
    envEntries.push(`    <key>${escapeXml(k)}</key>\n    <string>${escapeXml(v)}</string>`);
  }
  const envSection =
    envEntries.length > 0
      ? `  <key>EnvironmentVariables</key>\n  <dict>\n${envEntries.join('\n')}\n  </dict>\n`
      : '';
  const workDir = String(workingDirectory || os.tmpdir());
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key>`,
    `  <string>${escapeXml(label)}</string>`,
    `  <key>ProgramArguments</key>`,
    '  <array>',
    argsXml,
    '  </array>',
    `  <key>WorkingDirectory</key>`,
    `  <string>${escapeXml(workDir)}</string>`,
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <false/>',
    '  <key>ProcessType</key>',
    '  <string>Standard</string>',
    '  <key>AbandonProcessGroup</key>',
    '  <true/>',
    envSection.trimEnd(),
    '</dict>',
    '</plist>',
    '',
  ]
    .filter((line, idx, arr) => !(line === '' && idx < arr.length - 1))
    .join('\n');
}

export function buildCuratedLaunchdEnv(baseEnv = {}, { useElectronAsNode = false, label = '', plistPath = '' } = {}) {
  const out = {};
  for (const key of CURATED_ENV_KEYS) {
    const val = baseEnv && typeof baseEnv[key] === 'string' ? baseEnv[key] : '';
    if (val) out[key] = val;
  }
  if (!out.HOME) {
    try {
      const h = os.homedir();
      if (h) out.HOME = h;
    } catch {}
  }
  if (!out.PATH) {
    out.PATH = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
  }
  if (useElectronAsNode) out.ELECTRON_RUN_AS_NODE = '1';
  if (label) out[LAUNCHD_ARCHIVE_LABEL_ENV] = label;
  if (plistPath) out[LAUNCHD_ARCHIVE_PLIST_ENV] = plistPath;
  return out;
}

export function pruneStaleLaunchdPlists(
  archiveDir,
  {
    nowMs = Date.now(),
    maxAgeMs = STALE_PLIST_MAX_AGE_MS,
    uid = -1,
    execFileSyncFn = execFileSync,
    readdirSyncFn = fs.readdirSync,
    lstatSyncFn = fs.lstatSync,
    unlinkSyncFn = fs.unlinkSync,
  } = {}
) {
  let pruned = 0;
  try {
    const names = readdirSyncFn(archiveDir);
    for (const name of names) {
      const m = LAUNCHD_ARCHIVE_PLIST_RE.exec(String(name || ''));
      if (!m) continue;
      const fullPath = path.join(archiveDir, name);
      try {
        const st = lstatSyncFn(fullPath);
        if (!st || st.isSymbolicLink() || !st.isFile()) continue;
        if (nowMs - st.mtimeMs < maxAgeMs) continue;
        if (uid >= 0) {
          const staleLabel = `${LAUNCHD_ARCHIVE_LABEL_PREFIX}${m[1]}`;
          try {
            execFileSyncFn('/bin/launchctl', ['bootout', `gui/${uid}/${staleLabel}`], {
              encoding: 'utf8',
              timeout: 3000,
              stdio: ['ignore', 'ignore', 'ignore'],
            });
          } catch {}
        }
        unlinkSyncFn(fullPath);
        pruned += 1;
      } catch {}
    }
  } catch {}
  return pruned;
}

export function spawnMacosLaunchdArchiveTask({
  archiveDir,
  nodeExec,
  scriptPath,
  taskFile,
  useElectronAsNode = false,
  baseEnv = process.env,
  execFileSyncFn = execFileSync,
  getUidFn = null,
  writeAtomicFn = null,
  assertSafeChainFn = null,
  randomHexFn = null,
  workingDirectory = os.tmpdir(),
} = {}) {
  const uid = resolveNumericUid(getUidFn);
  if (uid < 0) {
    return { spawned: false, error: 'Unable to resolve numeric macOS user ID for launchctl' };
  }
  const hex =
    typeof randomHexFn === 'function'
      ? String(randomHexFn()).toLowerCase()
      : crypto.randomBytes(6).toString('hex');
  if (!/^[a-f0-9]{12}$/.test(hex)) {
    return { spawned: false, error: 'Invalid launchd task id' };
  }
  const label = `${LAUNCHD_ARCHIVE_LABEL_PREFIX}${hex}`;
  const plistPath = path.join(archiveDir, `.archive-launchd-${hex}.plist`);

  pruneStaleLaunchdPlists(archiveDir, { uid, execFileSyncFn });

  try {
    if (typeof assertSafeChainFn === 'function') {
      assertSafeChainFn(plistPath, 'launchd archive plist');
    }
    const envMap = buildCuratedLaunchdEnv(baseEnv, { useElectronAsNode, label, plistPath });
    const plistXml = buildLaunchdTaskPlist({
      label,
      programArgs: [nodeExec, scriptPath, `--run-task=${taskFile}`],
      workingDirectory,
      env: envMap,
    });
    if (typeof writeAtomicFn === 'function') {
      writeAtomicFn(plistPath, plistXml, 0o600);
    } else {
      fs.writeFileSync(plistPath, plistXml, { encoding: 'utf8', mode: 0o600 });
    }
    const launchctlEnv = {
      HOME: envMap.HOME || os.homedir(),
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      ...(envMap.USER ? { USER: envMap.USER } : {}),
      ...(envMap.LOGNAME ? { LOGNAME: envMap.LOGNAME } : {}),
      ...(envMap.TMPDIR ? { TMPDIR: envMap.TMPDIR } : {}),
    };
    execFileSyncFn('/bin/launchctl', ['bootstrap', `gui/${uid}`, plistPath], {
      encoding: 'utf8',
      timeout: 5000,
      cwd: workingDirectory,
      env: launchctlEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return {
      spawned: true,
      pid: 0,
      method: 'macos-launchd',
      label,
      plistPath,
      useElectronAsNode,
      taskFile,
    };
  } catch (err) {
    try { fs.unlinkSync(plistPath); } catch {}
    const stderr = err && err.stderr ? String(err.stderr).trim().slice(0, 300) : '';
    const status = err && Number.isInteger(err.status) ? err.status : null;
    return { spawned: false, error: String(err?.message || err), stderr, status };
  }
}

export function cleanupLaunchdArchiveJob({
  env = process.env,
  bootout = false,
  getUidFn = null,
  spawnFn = spawn,
  lstatSyncFn = fs.lstatSync,
  unlinkSyncFn = fs.unlinkSync,
} = {}) {
  const label = String(env?.[LAUNCHD_ARCHIVE_LABEL_ENV] || '').trim();
  const plistPath = String(env?.[LAUNCHD_ARCHIVE_PLIST_ENV] || '').trim();
  let plistRemoved = false;
  let bootoutScheduled = false;

  if (plistPath && LAUNCHD_ARCHIVE_PLIST_RE.test(path.basename(plistPath))) {
    try {
      const st = lstatSyncFn(plistPath);
      if (st && !st.isSymbolicLink() && st.isFile()) {
        unlinkSyncFn(plistPath);
        plistRemoved = true;
      }
    } catch {}
  }

  if (bootout && LAUNCHD_ARCHIVE_LABEL_RE.test(label)) {
    const uid = resolveNumericUid(getUidFn);
    if (uid >= 0) {
      try {
        const child = spawnFn('/bin/launchctl', ['bootout', `gui/${uid}/${label}`], {
          detached: true,
          stdio: 'ignore',
        });
        if (child && typeof child.on === 'function') child.on('error', () => {});
        if (child && typeof child.unref === 'function') child.unref();
        bootoutScheduled = Boolean(child);
      } catch {}
    }
  }

  return { plistRemoved, bootoutScheduled, label: LAUNCHD_ARCHIVE_LABEL_RE.test(label) ? label : '' };
}

export function prepareArchiveWorkerRuntime({
  archiveDir = '',
  traceFn = null,
  platform = process.platform,
  env = process.env,
  proc = process,
} = {}) {
  const cleaned = cleanupLaunchdArchiveJob({ env, bootout: false });
  const safeTrace = (event, detail) => {
    if (typeof traceFn === 'function') {
      try { traceFn(event, detail); } catch {}
    }
  };
  safeTrace('WORKER_BOOT', {
    ppid: Number(proc?.ppid) || 0,
    execPath: String(proc?.execPath || ''),
    launchdLabel: cleaned.label || '',
    plistRemoved: cleaned.plistRemoved,
  });

  const installed = [];
  if (platform !== 'win32' && proc && typeof proc.on === 'function') {
    const signals = platform === 'darwin' ? ['SIGHUP', 'SIGTERM'] : ['SIGHUP'];
    for (const sig of signals) {
      const handler = () => {
        safeTrace('SIGNAL_IGNORED', { signal: sig, ppid: Number(proc?.ppid) || 0, launchdLabel: cleaned.label || '' });
      };
      try {
        proc.on(sig, handler);
        installed.push([sig, handler]);
      } catch {}
    }
  }

  return () => {
    for (const [sig, handler] of installed) {
      try {
        if (typeof proc?.removeListener === 'function') proc.removeListener(sig, handler);
      } catch {}
    }
    cleanupLaunchdArchiveJob({ env, bootout: true });
  };
}

export function launchDetachedArchiveWorker({
  targetPlatform = process.platform,
  archiveDir,
  action = 'archive-and-restart',
  safeNodeExec,
  useElectronAsNode = false,
  scriptPath,
  taskFile,
  safeTaskFile = taskFile,
  opts = {},
  writeActiveTaskFn,
  writeAtomicTextFn,
  assertSafeChainFn,
  traceFn = null,
} = {}) {
  const baseEnv = opts.env && typeof opts.env === 'object' ? opts.env : process.env;
  const cleanEnv = { ...baseEnv };
  if (useElectronAsNode) cleanEnv.ELECTRON_RUN_AS_NODE = '1';
  else delete cleanEnv.ELECTRON_RUN_AS_NODE;
  const safeTrace = (event, detail) => {
    if (typeof traceFn === 'function') {
      try { traceFn(event, detail); } catch {}
    }
  };

  const cleanupTaskFile = () => {
    try { fs.unlinkSync(taskFile); } catch {}
  };

  const shouldTryMacosLaunchd =
    targetPlatform === 'darwin' &&
    !opts.disableMacosLaunchd &&
    (typeof opts.launchctlFn === 'function' || typeof opts.spawnFn !== 'function');

  if (shouldTryMacosLaunchd) {
    const ldRes = spawnMacosLaunchdArchiveTask({
      archiveDir,
      nodeExec: safeNodeExec,
      scriptPath,
      taskFile: safeTaskFile,
      useElectronAsNode,
      baseEnv,
      execFileSyncFn: typeof opts.launchctlFn === 'function' ? opts.launchctlFn : execFileSync,
      getUidFn: opts.getUidFn,
      writeAtomicFn: writeAtomicTextFn,
      assertSafeChainFn,
      randomHexFn: opts.randomHexFn,
    });
    if (ldRes.spawned) {
      writeActiveTaskFn(archiveDir, { action, pid: 0, handoff: true, id: ldRes.label });
      safeTrace('TASK_SPAWN', {
        method: 'macos-launchd',
        action,
        label: ldRes.label,
        nodeExec: safeNodeExec,
        useElectronAsNode,
      });
      return ldRes;
    }
    safeTrace('LAUNCHD_FALLBACK', {
      action,
      error: ldRes.error || '',
      stderr: ldRes.stderr || '',
      status: ldRes.status ?? null,
      nodeExec: safeNodeExec,
    });
    if (opts.launchctlOnly) {
      cleanupTaskFile();
      return { spawned: false, code: 'SPAWN_FAILED', error: ldRes.error || 'launchctl bootstrap failed', taskFile: '' };
    }
  }

  const hasCustomSpawn = typeof opts.spawnFn === 'function';
  const spawnFn = hasCustomSpawn ? opts.spawnFn : spawn;
  const useNohup =
    targetPlatform === 'darwin' &&
    !hasCustomSpawn &&
    !opts.disableNohup &&
    fs.existsSync('/usr/bin/nohup');
  const spawnBin = useNohup ? '/usr/bin/nohup' : safeNodeExec;
  const spawnArgs = useNohup
    ? [safeNodeExec, scriptPath, `--run-task=${safeTaskFile}`]
    : [scriptPath, `--run-task=${safeTaskFile}`];
  const spawnMethod = useNohup ? 'nohup-detached-spawn' : 'detached-spawn';
  const spawnOpts = {
    detached: true,
    stdio: 'ignore',
    cwd: os.tmpdir(),
    env: cleanEnv,
    ...(targetPlatform === 'win32' ? { windowsHide: true } : {}),
  };

  try {
    const child = spawnFn(spawnBin, spawnArgs, spawnOpts);
    if (child && typeof child.on === 'function') child.on('error', () => {});
    if (!child || !child.pid) {
      cleanupTaskFile();
      return { spawned: false, code: 'SPAWN_FAILED', error: 'Failed to launch detached archive worker', taskFile: '' };
    }
    if (typeof child.unref === 'function') child.unref();
    writeActiveTaskFn(archiveDir, { action, pid: child.pid });
    safeTrace('TASK_SPAWN', {
      method: spawnMethod,
      action,
      pid: child.pid,
      nodeExec: safeNodeExec,
      useElectronAsNode,
    });
    return { spawned: true, pid: child.pid, method: spawnMethod, useElectronAsNode, taskFile };
  } catch (err) {
    cleanupTaskFile();
    return { spawned: false, code: 'SPAWN_FAILED', error: String(err?.message || err), taskFile: '' };
  }
}
