import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const convAuraSrc = fs.readFileSync(path.join(ROOT, 'conv-aura.js'), 'utf8');

function createMockAuraEnv({ perfMode = 'balanced', motionOk = true, dark = true, ambient = 1 } = {}) {
  let now = 1000;
  let rafSeq = 0;
  let timerSeq = 0;
  const rafs = new Map();
  const timers = new Map();
  const docLs = new Map();
  const winLs = new Map();
  const draws = [];
  let releasedBacking = 0;
  let cleared = 0;
  let paused = false;
  let motionFlag = motionOk;
  let ambVal = ambient;
  let moCb = null;

  const mkEl = (tag, w = 960, h = 600) => {
    const attrs = new Map();
    const styleMap = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      isConnected: true,
      parentElement: null,
      children: [],
      clientWidth: w,
      clientHeight: h,
      width: 0,
      height: 0,
      hidden: false,
      className: '',
      dataset: {},
      style: {
        setProperty(k, v) { styleMap.set(k, String(v)); },
        getPropertyValue(k) { return styleMap.get(k) || ''; },
      },
      get firstChild() { return this.children[0] || null; },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'data-ag-cs-perf-mode') this.dataset.agCsPerfMode = String(v);
        if (moCb && this === html) moCb([{ type: 'attributes', attributeName: k, target: this }]);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'data-ag-cs-perf-mode') delete this.dataset.agCsPerfMode;
        if (moCb && this === html) moCb([{ type: 'attributes', attributeName: k, target: this }]);
      },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      insertBefore(c, ref) {
        c.parentElement = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, c);
        else this.children.unshift(c);
        return c;
      },
      remove() {
        if (this.parentElement) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
          this.parentElement = null;
        }
        this.isConnected = false;
      },
      contains(n) { for (let c = n; c; c = c.parentElement) if (c === this) return true; return false; },
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    };
    return el;
  };

  const html = mkEl('html');
  html.setAttribute('data-ag-cs-perf-mode', perfMode);
  html.setAttribute('data-ag-cs-motion', motionOk ? 'ultra' : 'subtle');
  const body = mkEl('body');
  const seat = mkEl('div', 960, 600);
  const conv = mkEl('div', 960, 600);
  conv.setAttribute('data-testid', 'conversation-view');
  seat.appendChild(conv);
  body.appendChild(seat);
  html.appendChild(body);

  const doc = {
    hidden: false,
    documentElement: html,
    body,
    hasFocus: () => true,
    createElement: (t) => mkEl(t, 0, 0),
    querySelector: (sel) => (sel === '[data-testid="conversation-view"]' ? conv : null),
    querySelectorAll: (sel) => (sel === '[data-testid="conversation-view"]' ? [conv] : []),
    addEventListener(t, fn) { if (!docLs.has(t)) docLs.set(t, new Set()); docLs.get(t).add(fn); },
    removeEventListener(t, fn) { docLs.get(t)?.delete(fn); },
  };

  class MockMO {
    constructor(cb) { moCb = cb; }
    observe() {}
    disconnect() { moCb = null; }
  }

  const sb = {
    document: doc,
    devicePixelRatio: 1,
    performance: { now: () => now },
    MutationObserver: MockMO,
    requestAnimationFrame(fn) { const id = ++rafSeq; rafs.set(id, fn); return id; },
    cancelAnimationFrame(id) { rafs.delete(id); },
    setTimeout(fn, ms) { const id = ++timerSeq; timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(t, fn) { if (!winLs.has(t)) winLs.set(t, new Set()); winLs.get(t).add(fn); },
    removeEventListener(t, fn) { winLs.get(t)?.delete(fn); },
    WeakMap, WeakSet, Map, Set, Array, Object, Math, Number, String, Boolean, Date,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(convAuraSrc, sb, { filename: 'conv-aura.js' });

  const ctl = sb.__agPrismConvAura.createConvAuraController({
    isDestroyed: () => false,
    isHomeRippleEnabled: () => true,
    isMotionStandardOrUltra: () => motionFlag,
    isDarkTheme: () => dark,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => ambVal,
    getSpectrumMode: () => 'default',
    isWindowFocused: () => true,
    rippleCore: {
      resolveHorizonDpr: () => 1,
      mountBrandHorizonGlow: (cv) => ({
        mode: 'webgl2',
        resize(w, h, dpr) { cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr)); },
        invalidate() {},
        clear() { cleared += 1; },
        releaseBackingStore() { releasedBacking += 1; cv.width = cv.height = 0; },
        setPaused(v) { paused = Boolean(v); },
        draw(t, isDk, str, extra) { draws.push({ t, str, reach: extra.reach, speed: extra.speed, still: false }); },
        drawStaticSnapshot(t, isDk, str, extra) { draws.push({ t, str, reach: extra.reach, speed: extra.speed, still: true }); },
        dispose() {},
      }),
    },
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });

  const advance300Hz = (totalMs) => {
    const end = now + totalMs;
    while (now < end) {
      now += 1000 / 300;
      for (const [id, rec] of [...timers.entries()]) {
        if (rec.at <= now) { timers.delete(id); rec.fn(); }
      }
      const pending = [...rafs.entries()];
      rafs.clear();
      for (const [, fn] of pending) fn(now);
    }
  };

  return {
    ctl, html, doc, rafs, timers, draws,
    getReleasedBacking: () => releasedBacking,
    getCleared: () => cleared,
    isPaused: () => paused,
    setMotionOk: (v) => { motionFlag = v; html.setAttribute('data-ag-cs-motion', v ? 'ultra' : 'subtle'); },
    setAmbient: (v) => { ambVal = v; ctl.setAmbientIntensity(v); },
    emitWin: (t) => { for (const fn of [...(winLs.get(t) || [])]) fn({}); },
    emitDoc: (t) => { for (const fn of [...(docLs.get(t) || [])]) fn({}); },
    advance300Hz,
  };
}

test('B10-7 (#213): balanced and quality idle aura stay gently breathing with dual-harmonic wave and zero 300Hz rAF spin', () => {
  const bal = createMockAuraEnv({ perfMode: 'balanced', motionOk: true });
  try {
    bal.ctl.sync();
    const inst = bal.ctl.getInstance();
    bal.advance300Hz(2500);
    assert.equal(inst.phase, 'idle');
    assert.equal(inst.sleeping, false, 'balanced idle aura must stay alive past 1200ms');
    assert.equal(bal.rafs.size, 0, 'must pace via timer, not spin rAF at 300Hz');
    const c0 = bal.draws.length;
    bal.advance300Hz(1000);
    const balFps = bal.draws.length - c0;
    assert.ok(balFps >= 14 && balFps <= 21, `balanced idle expected ~15-19fps, got ${balFps}`);
    const recent = bal.draws.slice(c0);
    assert.ok(recent.every((d) => d.still === false && d.speed === 0.72), 'idle micro-motion must draw live frames at calm speed 0.72');
    const strs = recent.map((d) => d.str);
    assert.ok(Math.max(...strs) - Math.min(...strs) > 0.001, 'dual-harmonic idle wave must gently modulate strength over time');
  } finally {
    bal.ctl.unmount();
  }

  const qual = createMockAuraEnv({ perfMode: 'quality', motionOk: true });
  try {
    qual.ctl.sync();
    qual.advance300Hz(1500);
    const c0 = qual.draws.length;
    qual.advance300Hz(1000);
    const qualFps = qual.draws.length - c0;
    assert.ok(qualFps >= 21 && qualFps <= 28, `quality idle expected ~23-26fps, got ${qualFps}`);
    assert.equal(qual.ctl.getInstance().sleeping, false);
  } finally {
    qual.ctl.unmount();
  }
});

test('B10-7 (#213): performance/eco, subtle/off, blur, hidden, and ambient=0 strictly enforce 0fps sleep and VRAM release', () => {
  const env = createMockAuraEnv({ perfMode: 'balanced', motionOk: true });
  try {
    env.ctl.sync();
    const inst = env.ctl.getInstance();
    env.advance300Hz(1500);
    assert.equal(inst.sleeping, false);

    // 1) Switch balanced -> performance mid-idle -> immediate 0fps sleep
    env.html.setAttribute('data-ag-cs-perf-mode', 'performance');
    assert.equal(inst.sleeping, true, 'switching to performance must sleep idle aura immediately');
    assert.equal(env.timers.size, 0);
    assert.equal(env.rafs.size, 0);
    const dPerf = env.draws.length;
    env.advance300Hz(1500);
    assert.equal(env.draws.length, dPerf, 'performance idle must draw 0 frames');

    // 2) Switch performance -> balanced -> seamlessly resumes breathing
    env.html.setAttribute('data-ag-cs-perf-mode', 'balanced');
    assert.equal(inst.sleeping, false, 'switching back to balanced must resume idle breathing');
    env.advance300Hz(400);
    assert.ok(env.draws.length > dPerf);

    // 3) Window blur -> immediate 0fps sleep, focus -> resumes
    env.emitWin('blur');
    assert.equal(inst.sleeping, true, 'blur must sleep immediately');
    const dBlur = env.draws.length;
    env.advance300Hz(800);
    assert.equal(env.draws.length, dBlur, 'blurred window must draw 0 frames');
    env.emitWin('focus');
    assert.equal(inst.sleeping, false, 'focus must resume idle breathing');

    // 4) Document hidden -> 0fps sleep + backing store VRAM release
    const relBefore = env.getReleasedBacking();
    env.doc.hidden = true;
    env.emitDoc('visibilitychange');
    assert.equal(inst.sleeping, true);
    assert.ok(env.getReleasedBacking() > relBefore, 'hidden document must release GPU backing store');
    env.doc.hidden = false;
    env.emitDoc('visibilitychange');
    assert.equal(inst.sleeping, false);

    // 5) motionLevel subtle/off -> 0fps sleep + VRAM release
    env.setMotionOk(false);
    assert.equal(inst.sleeping, true, 'motion subtle/off must sleep immediately');
    const dSub = env.draws.length;
    env.advance300Hz(800);
    assert.equal(env.draws.length, dSub, 'subtle/off motion must draw 0 frames');
    env.setMotionOk(true);
    assert.equal(inst.sleeping, false);

    // 6) ambient=0 -> immediate clear + 0fps sleep + VRAM release
    const clrBefore = env.getCleared();
    env.setAmbient(0);
    assert.equal(inst.sleeping, true);
    assert.equal(inst.sleepReason, 'ambient-zero');
    assert.ok(env.getCleared() > clrBefore);
  } finally {
    env.ctl.unmount();
  }
});
