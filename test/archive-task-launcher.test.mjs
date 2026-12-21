import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as arch from '../sidecars/daemon/conversation-archive.mjs';
import {
  LAUNCHD_ARCHIVE_LABEL_ENV,
  LAUNCHD_ARCHIVE_LABEL_PREFIX,
  LAUNCHD_ARCHIVE_PLIST_ENV,
  buildCuratedLaunchdEnv,
  buildLaunchdTaskPlist,
  cleanupLaunchdArchiveJob,
  prepareArchiveWorkerRuntime,
  pruneStaleLaunchdPlists,
} from '../sidecars/daemon/archive-task-launcher.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('archive-task-launcher: builds XML-escaped transient launchd plist with curated non-secret env', () => {
  const label = `${LAUNCHD_ARCHIVE_LABEL_PREFIX}a1b2c3d4e5f6`;
  const env = buildCuratedLaunchdEnv(
    {
      HOME: '/Users/demo',
      PATH: '/opt/homebrew/bin:/usr/bin:/bin',
      GOMEMLIMIT: '3GiB',
      OPENAI_API_KEY: 'sk-should-never-leak',
      GH_TOKEN: 'ghp_should_never_leak',
      ELECTRON_RUN_AS_NODE: '1',
    },
    {
      useElectronAsNode: false,
      label,
      plistPath: '/tmp/a&b/.archive-launchd-a1b2c3d4e5f6.plist',
    }
  );

  assert.equal(env.HOME, '/Users/demo');
  assert.equal(env.GOMEMLIMIT, '3GiB');
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.GH_TOKEN, undefined);
  assert.equal(env[LAUNCHD_ARCHIVE_LABEL_ENV], label);

  const xml = buildLaunchdTaskPlist({
    label,
    programArgs: ['/opt/homebrew/bin/node', '/path/with <xml>&"quotes"/script.mjs', '--run-task=/tmp/t.json'],
    workingDirectory: '/tmp',
    env,
  });

  assert.ok(xml.includes(`<string>${label}</string>`));
  assert.ok(xml.includes('&lt;xml&gt;&amp;&quot;quotes&quot;'));
  assert.ok(xml.includes('<key>RunAtLoad</key>\n  <true/>'));
  assert.ok(xml.includes('<key>KeepAlive</key>\n  <false/>'));
  assert.ok(xml.includes('<key>ProcessType</key>\n  <string>Standard</string>'));
  assert.ok(xml.includes('<key>AbandonProcessGroup</key>\n  <true/>'));
  assert.equal(xml.includes('should-never-leak'), false);
  assert.throws(() => buildLaunchdTaskPlist({ label: 'bad.label', programArgs: ['/bin/echo'] }));
});

test('archive-task-launcher: darwin spawnDetachedArchiveTask bootstraps gui/<uid> launchd job and falls back cleanly on error', () => {
  const tmpRoot = makeTempDir('ag-prism-launchd-');
  try {
    const convDir = path.join(tmpRoot, 'conversations');
    const archiveDir = path.join(tmpRoot, 'archive');
    const fakeNode = path.join(tmpRoot, 'node');
    const fakeScript = path.join(tmpRoot, 'conversation-archive.mjs');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });
    fs.writeFileSync(fakeNode, '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(fakeScript, '// stub\n', 'utf8');

    const launchctlCalls = [];
    const spawnCalls = [];
    const res = arch.spawnDetachedArchiveTask(
      { action: 'archive-and-restart', convDir, archiveDir, gracefulQuit: true, relaunch: true },
      {
        platform: 'darwin',
        nodeExecPath: fakeNode,
        scriptPath: fakeScript,
        getUidFn: () => 501,
        randomHexFn: () => 'abcdef012345',
        env: { HOME: tmpRoot, PATH: '/usr/bin:/bin', SECRET_TOKEN: 'must-not-write' },
        launchctlFn: (bin, args) => {
          launchctlCalls.push({ bin, args });
          return '';
        },
        spawnFn: (...args) => {
          spawnCalls.push(args);
          return { pid: 9999, on() {}, unref() {} };
        },
      }
    );

    assert.equal(res.spawned, true);
    assert.equal(res.method, 'macos-launchd');
    assert.equal(res.label, `${LAUNCHD_ARCHIVE_LABEL_PREFIX}abcdef012345`);
    assert.equal(spawnCalls.length, 0, 'launchd success must not fall back to detached spawn');
    assert.equal(launchctlCalls.length, 1);
    assert.equal(launchctlCalls[0].bin, '/bin/launchctl');
    assert.deepEqual(launchctlCalls[0].args, ['bootstrap', 'gui/501', res.plistPath]);
    assert.equal(fs.existsSync(res.plistPath), true);
    const plistText = fs.readFileSync(res.plistPath, 'utf8');
    assert.equal(plistText.includes('must-not-write'), false);
    assert.ok(plistText.includes(res.label));

    const activeState = arch.inspectActiveArchiveTask(archiveDir);
    assert.equal(activeState.active, true);
    assert.equal(activeState.reason, 'handoff_fresh');

    // Fallback: if launchctl bootstrap throws, remove transient plist and fall back to detached-spawn
    const fallbackSpawns = [];
    const fallbackRes = arch.spawnDetachedArchiveTask(
      { action: 'auto-exit-archive', convDir, archiveDir, gracefulQuit: false, relaunch: false },
      {
        platform: 'darwin',
        nodeExecPath: fakeNode,
        scriptPath: fakeScript,
        getUidFn: () => 501,
        randomHexFn: () => '112233445566',
        launchctlFn: () => {
          throw new Error('Bootstrap failed: 5: Input/output error');
        },
        spawnFn: (bin, args, opts) => {
          fallbackSpawns.push({ bin, args, opts });
          return { pid: 7777, on() {}, unref() {} };
        },
      }
    );

    assert.equal(fallbackRes.spawned, true);
    assert.equal(fallbackRes.method, 'detached-spawn');
    assert.equal(fallbackRes.pid, 7777);
    assert.equal(fallbackSpawns.length, 1);
    assert.equal(fs.existsSync(path.join(archiveDir, '.archive-launchd-112233445566.plist')), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('archive-task-launcher: prunes stale plists and cleans up active launchd job safely', () => {
  const tmpRoot = makeTempDir('ag-prism-launchd-clean-');
  try {
    const stalePlist = path.join(tmpRoot, '.archive-launchd-000000000001.plist');
    const freshPlist = path.join(tmpRoot, '.archive-launchd-000000000002.plist');
    const unrelatedFile = path.join(tmpRoot, 'keep.plist');
    fs.writeFileSync(stalePlist, '<plist/>', 'utf8');
    fs.writeFileSync(freshPlist, '<plist/>', 'utf8');
    fs.writeFileSync(unrelatedFile, '<plist/>', 'utf8');

    const oldDate = new Date(Date.now() - 20 * 60 * 1000);
    fs.utimesSync(stalePlist, oldDate, oldDate);

    const bootoutCalls = [];
    const pruned = pruneStaleLaunchdPlists(tmpRoot, {
      uid: 501,
      execFileSyncFn: (bin, args) => {
        bootoutCalls.push({ bin, args });
        return '';
      },
    });
    assert.equal(pruned, 1);
    assert.equal(fs.existsSync(stalePlist), false);
    assert.equal(fs.existsSync(freshPlist), true);
    assert.equal(fs.existsSync(unrelatedFile), true);
    assert.deepEqual(bootoutCalls, [
      { bin: '/bin/launchctl', args: ['bootout', `gui/501/${LAUNCHD_ARCHIVE_LABEL_PREFIX}000000000001`] },
    ]);

    const spawnedBootouts = [];
    const cleaned = cleanupLaunchdArchiveJob({
      env: {
        [LAUNCHD_ARCHIVE_LABEL_ENV]: `${LAUNCHD_ARCHIVE_LABEL_PREFIX}000000000002`,
        [LAUNCHD_ARCHIVE_PLIST_ENV]: freshPlist,
      },
      bootout: true,
      getUidFn: () => 501,
      spawnFn: (bin, args, opts) => {
        spawnedBootouts.push({ bin, args, opts });
        return { pid: 1234, on() {}, unref() {} };
      },
    });
    assert.equal(cleaned.plistRemoved, true);
    assert.equal(cleaned.bootoutScheduled, true);
    assert.equal(fs.existsSync(freshPlist), false);
    assert.equal(spawnedBootouts.length, 1);
    assert.equal(spawnedBootouts[0].bin, '/bin/launchctl');
    assert.deepEqual(spawnedBootouts[0].args, ['bootout', `gui/501/${LAUNCHD_ARCHIVE_LABEL_PREFIX}000000000002`]);
    assert.equal(spawnedBootouts[0].opts.detached, true);

    // prepareArchiveWorkerRuntime installs SIGHUP + SIGTERM shields on darwin, traces WORKER_BOOT & SIGNAL_IGNORED, and cleans up on disarm
    const events = [];
    const listeners = new Map();
    const fakeProc = {
      ppid: 1,
      execPath: '/opt/homebrew/bin/node',
      on(sig, fn) {
        listeners.set(sig, fn);
      },
      removeListener(sig, fn) {
        if (listeners.get(sig) === fn) listeners.delete(sig);
      },
    };
    const disarm = prepareArchiveWorkerRuntime({
      archiveDir: tmpRoot,
      platform: 'darwin',
      env: {},
      proc: fakeProc,
      traceFn: (ev, det) => events.push({ ev, det }),
    });
    assert.equal(listeners.has('SIGHUP'), true);
    assert.equal(listeners.has('SIGTERM'), true);
    listeners.get('SIGTERM')();
    assert.equal(events[0].ev, 'WORKER_BOOT');
    assert.equal(events[0].det.ppid, 1);
    assert.equal(events[1].ev, 'SIGNAL_IGNORED');
    assert.equal(events[1].det.signal, 'SIGTERM');
    disarm();
    assert.equal(listeners.size, 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
