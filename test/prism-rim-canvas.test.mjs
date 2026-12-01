// prism-rim-canvas 模块域单测：主输入框全周棱镜光 vs 问答卡/排队卡底边环境棱镜反射
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const { createPrismRimCanvasController } = require(path.join(ROOT, 'prism-rim-canvas.js'));

function createMockRimDom() {
  const attrsOf = new WeakMap();
  const makeStyle = () => {
    const map = new Map();
    return {
      setProperty(k, v) { map.set(k, String(v)); },
      getPropertyValue(k) { return map.get(k) || ''; },
      removeProperty(k) { map.delete(k); },
    };
  };
  const makeCtx = () => {
    const ops = [];
    return {
      ops,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
      clearRect(...a) { ops.push(['clearRect', ...a]); },
      beginPath() {},
      roundRect(...a) { ops.push(['roundRect', ...a]); },
      moveTo() {},
      arcTo() {},
      closePath() {},
      save() { ops.push(['save']); },
      restore() { ops.push(['restore']); },
      clip() { ops.push(['clip']); },
      translate(...a) { ops.push(['translate', ...a]); },
      fillRect(...a) { ops.push(['fillRect', ...a]); },
      stroke() { ops.push(['stroke', this.lineWidth, this.globalAlpha, this.globalCompositeOperation]); },
      createRadialGradient(...a) {
        ops.push(['radial', ...a]);
        return { addColorStop() {} };
      },
      createLinearGradient(...a) {
        ops.push(['linear', ...a]);
        return { addColorStop() {} };
      },
    };
  };
  const boxes = [];
  const makeEl = (tag, attrs = {}, rect = { left: 100, top: 200, width: 400, height: 120, right: 500, bottom: 320 }) => {
    const am = new Map(Object.entries(attrs));
    const cls = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean));
    const kids = [];
    const ctx = tag === 'canvas' ? makeCtx() : null;
    const el = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      isConnected: true,
      width: 0,
      height: 0,
      style: makeStyle(),
      children: kids,
      parentElement: null,
      classList: {
        contains: (c) => cls.has(c),
        add: (...a) => a.forEach((c) => cls.add(c)),
        remove: (...a) => a.forEach((c) => cls.delete(c)),
      },
      getAttribute: (k) => (am.has(k) ? am.get(k) : null),
      setAttribute: (k, v) => {
        am.set(k, String(v));
        if (k === 'class') { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); }
      },
      removeAttribute: (k) => am.delete(k),
      hasAttribute: (k) => am.has(k),
      get firstElementChild() { return kids[0] || null; },
      get nextElementSibling() {
        const p = el.parentElement;
        if (!p) return null;
        const i = p.children.indexOf(el);
        return i >= 0 ? p.children[i + 1] || null : null;
      },
      appendChild(c) { c.parentElement = el; kids.push(c); return c; },
      remove() { el.isConnected = false; if (el.parentElement) { const i = el.parentElement.children.indexOf(el); if (i >= 0) el.parentElement.children.splice(i, 1); } },
      querySelector: (s) => (s === '.ag-cs-prism-rim-cv' ? kids.find((k) => k.className === 'ag-cs-prism-rim-cv') || null : null),
      getBoundingClientRect: () => rect,
      getContext: () => ctx,
      _ctx: ctx,
    };
    Object.defineProperty(el, 'className', {
      get: () => Array.from(cls).join(' '),
      set: (v) => { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    });
    attrsOf.set(el, am);
    return el;
  };
  const html = makeEl('html', { 'data-ag-cs-ambient': '1', 'data-ag-cs-motion': 'ultra', 'data-ag-cs-theme': 'dark' });
  const doc = {
    hidden: false,
    documentElement: html,
    createElement: (tag) => makeEl(tag),
    getElementById: () => null,
    querySelectorAll: (sel) => {
      if (sel.includes('data-ag-cs-prism-box="1"')) return boxes.filter((b) => b.getAttribute('data-ag-cs-prism-box') === '1');
      if (sel.includes('.ag-cs-prism-rim-cv')) return boxes.map((b) => b.querySelector('.ag-cs-prism-rim-cv')).filter(Boolean);
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, html, boxes, makeEl };
}

test('surface-composer-card 使用全周 prism rim，interaction-takeover-card 与 queued-messages-card 统一底边环境反射', () => {
  const { doc, boxes, makeEl } = createMockRimDom();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;
  const rafs = [];
  let now = 100;

  globalThis.document = doc;
  globalThis.requestAnimationFrame = (cb) => { rafs.push(cb); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.performance = { now: () => now };

  const composerCard = makeEl(
    'div',
    { class: 'surface-composer-card', 'data-ag-cs-prism-box': '1' },
    { left: 100, top: 760, width: 420, height: 96, right: 520, bottom: 856 }
  );
  const tkCard = makeEl(
    'div',
    { 'data-testid': 'interaction-takeover-card', class: 'agy-takeover-frame', 'data-ag-cs-prism-box': '1', 'data-ag-cs-prism-reflect': 'bottom' },
    { left: 100, top: 100, width: 420, height: 140, right: 520, bottom: 240 }
  );
  const queuedCard = makeEl(
    'div',
    { 'data-testid': 'queued-messages-card', 'data-ag-cs-prism-box': '1', 'data-ag-cs-prism-reflect': 'bottom' },
    { left: 100, top: 300, width: 420, height: 60, right: 520, bottom: 360 }
  );
  boxes.push(composerCard, tkCard, queuedCard);

  const ctl = createPrismRimCanvasController({
    isDestroyed: () => false,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => 1,
    getAccentTone: () => 'default',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); },
    runGuardedMut: (fn) => fn(),
  });

  try {
    ctl.mountNewBoxes();
    // 1) 鼠标停留在问答卡底边附近（y=210，不命中下方 queued/composer）-> 问答卡走底边环境棱镜反射（lineWidth 1.15 + 0.46x 衰减 + destination-in 线性渐变裁切）
    ctl.onPointerMove({ clientX: 260, clientY: 210, target: tkCard });
    while (rafs.length) rafs.shift()(now += 16);

    const compCv = composerCard.querySelector('.ag-cs-prism-rim-cv');
    const tkCv = tkCard.querySelector('.ag-cs-prism-rim-cv');
    const qCv = queuedCard.querySelector('.ag-cs-prism-rim-cv');
    assert.ok(compCv && tkCv && qCv, '主输入框、问答卡与排队卡均应挂载 prism rim canvas');

    const tkStroke = tkCv._ctx.ops.find((op) => op[0] === 'stroke');
    assert.ok(tkStroke, '问答卡应绘制底边环境棱镜反射 stroke');
    assert.equal(tkStroke[1], 1.15, '问答卡底边反射线宽应保持 1.15');
    assert.ok(tkStroke[2] < 0.5, '问答卡底边反射应经 0.46x 克制衰减');
    assert.equal(tkCv._ctx.ops.some((op) => op[0] === 'linear'), true, '问答卡应启用底边反射 destination-in 线性裁切');

    // 2) 鼠标移动到排队卡底边（y=358）-> 排队卡保持一致底边反射（lineWidth 1.15 + destination-in 线性渐变裁切）
    qCv._ctx.ops.length = 0;
    ctl.onPointerMove({ clientX: 260, clientY: 358, target: queuedCard });
    while (rafs.length) rafs.shift()(now += 16);
    const qStroke = qCv._ctx.ops.find((op) => op[0] === 'stroke');
    assert.ok(qStroke, '排队卡应正常绘制底边反射 stroke');
    assert.equal(qStroke[1], 1.15, '排队卡底边反射线宽应保持 1.15');
    assert.equal(qCv._ctx.ops.some((op) => op[0] === 'linear'), true, '排队卡应保留底边反射 destination-in 线性裁切');

    // 3) 鼠标停留在主输入框边缘（y=770）-> 主输入框全周光框应全强度绘制，且不触发 destination-in 裁切
    compCv._ctx.ops.length = 0;
    ctl.onPointerMove({ clientX: 260, clientY: 770, target: composerCard });
    while (rafs.length) rafs.shift()(now += 16);
    const compOps = compCv._ctx.ops;
    const compStroke = compOps.find((op) => op[0] === 'stroke');
    assert.ok(compStroke, '鼠标在主输入框边缘时必须绘制全周棱镜边框 stroke');
    assert.equal(compStroke[1], 1.45, '主输入框全周棱镜边框线宽应为 1.45');
    assert.equal(compStroke[2], 1, '主输入框全周棱镜边框不应被底边反射 0.46x 衰减');
    assert.equal(compOps.some((op) => op[0] === 'linear'), false, '主输入框全周光框不得套用 destination-in 底边渐变裁切');
  } finally {
    ctl.teardown();
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.performance = prevPerf;
  }

  // style.css 共享底边反射 canvas 样式与暗/浅双主题边缘质感契约
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.ok(
    css.includes('& .surface-composer-card>.ag-cs-prism-rim-cv,& [data-ag-cs-prism-reflect="bottom"]>.ag-cs-prism-rim-cv{'),
    'style.css 必须为 [data-ag-cs-prism-reflect="bottom"] 卡片（含问答卡与排队卡）挂载共享 .ag-cs-prism-rim-cv 定位样式'
  );
  assert.ok(
    css.includes('& :is([data-testid="interaction-takeover-card"],.agy-takeover-frame){border-color:var(--border,var(--ag-cs-border-2))!important}'),
    'style.css 必须赋予暗色问答卡与输入框呼应的边缘质感'
  );
  assert.ok(
    css.includes('border-color:rgba(15,23,42,.11)!important;box-shadow:var(--_sp),0 1px 3px rgba(15,23,42,.06)'),
    'style.css 必须赋予浅色问答卡清晰的边缘高光与质感'
  );
});

test('同一 surface-composer-card 节点圆角从 28px 切换为 10px/14px/6px 时，markDirty 与 invalidateMetrics 均立即同步 roundRect 半径绝不锁死旧值', () => {
  const { doc, boxes, makeEl } = createMockRimDom();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;
  const prevGcs = globalThis.getComputedStyle;
  const prevDpr = globalThis.devicePixelRatio;
  const rafs = [];
  let now = 100;
  let currentCornerPx = '28px';

  globalThis.document = doc;
  globalThis.requestAnimationFrame = (cb) => { rafs.push(cb); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.performance = { now: () => now };
  globalThis.devicePixelRatio = 1;
  globalThis.getComputedStyle = (el) => ({
    borderTopLeftRadius: el === composerCard ? currentCornerPx : '10px',
  });

  const composerCard = makeEl(
    'div',
    { class: 'surface-composer-card', 'data-ag-cs-prism-box': '1' },
    { left: 100, top: 760, width: 420, height: 96, right: 520, bottom: 856 }
  );
  boxes.push(composerCard);

  const ctl = createPrismRimCanvasController({
    isDestroyed: () => false,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => 1,
    getAccentTone: () => 'default',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); },
    runGuardedMut: (fn) => fn(),
  });

  try {
    ctl.mountNewBoxes();
    ctl.onPointerMove({ clientX: 260, clientY: 770, target: composerCard });
    while (rafs.length) rafs.shift()(now += 16);

    const readDrawnRoundRect = () => {
      const tr = compCv._ctx.ops.find((op) => op[0] === 'translate');
      const rr = compCv._ctx.ops.find((op) => op[0] === 'roundRect');
      assert.ok(tr && rr, '应包含 translate 与 roundRect 绘制指令');
      return [tr[1] + rr[1], tr[2] + rr[2], rr[3], rr[4], rr[5]];
    };

    const compCv = composerCard.querySelector('.ag-cs-prism-rim-cv');
    assert.ok(compCv, '主输入框应挂载 prism rim canvas');
    assert.equal(compCv.width, 422, 'w 应为 rect.width + ip(2)');
    assert.equal(compCv.height, 98, 'h 应为 rect.height + ip(2)');
    assert.deepEqual(readDrawnRoundRect(), [1, 1, 420, 96, 28], '初始 Chat 复用节点应按 28px 绘制');

    // 切回 Agent 模式：同一 DOM 节点圆角变为 10px，仅触发 markDirty() -> rfBox() 必须重读 readRad(box, 10)
    currentCornerPx = '10px';
    compCv._ctx.ops.length = 0;
    ctl.markDirty();
    ctl.onPointerMove({ clientX: 264, clientY: 770, target: composerCard });
    while (rafs.length) rafs.shift()(now += 16);
    assert.deepEqual(readDrawnRoundRect(), [1, 1, 420, 96, 10], 'markDirty() 重扫描后圆角必须立即同步为 10px，绝不滞留 28px');

    // 切换 cornerStyle=soft (14px) 并调用 invalidateMetrics()，无需移动鼠标也要直接刷新重绘
    currentCornerPx = '14px';
    compCv._ctx.ops.length = 0;
    ctl.invalidateMetrics();
    while (rafs.length) rafs.shift()(now += 16);
    assert.deepEqual(readDrawnRoundRect(), [1, 1, 420, 96, 14], 'invalidateMetrics() 应立即以 14px 同心重绘');

    // 切换 cornerStyle=sharp (6px) 并调用 invalidateMetrics()
    currentCornerPx = '6px';
    compCv._ctx.ops.length = 0;
    ctl.invalidateMetrics();
    while (rafs.length) rafs.shift()(now += 16);
    assert.deepEqual(readDrawnRoundRect(), [1, 1, 420, 96, 6], 'invalidateMetrics() 应立即以 6px 同心重绘');
  } finally {
    ctl.teardown();
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.performance = prevPerf;
    globalThis.getComputedStyle = prevGcs;
    globalThis.devicePixelRatio = prevDpr;
  }

  // 验证 ui-runtime.js 监听 data-ag-prism-mode 与 data-ag-cs-corners 变更时均调用 invRim()
  const uiRt = fs.readFileSync(path.join(ROOT, 'ui-runtime.js'), 'utf8');
  assert.ok(uiRt.includes('data-ag-cs-corners'), 'ui-runtime.js ROOT_ATTR_FILTER 必须包含 data-ag-cs-corners');
  assert.match(
    uiRt,
    /if\s*\(an\s*===\s*'data-ag-prism-mode'\s*\|\|\s*an\s*===\s*'data-ag-cs-corners'\)\s*\{\s*invRim\(\);/,
    'ui-runtime.js 必须在 data-ag-prism-mode 或 data-ag-cs-corners 变更时立即调用 invRim()'
  );
});

test('prism-rim-canvas 事件驱动矩形与圆角缓存、setTimeout 限帧、空闲 display:none 消灭幽灵合成层', () => {
  const { doc, boxes, makeEl } = createMockRimDom();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;
  const prevGcs = globalThis.getComputedStyle;
  const prevDpr = globalThis.devicePixelRatio;
  const prevRo = globalThis.ResizeObserver;
  const prevSetT = globalThis.setTimeout;
  const prevClrT = globalThis.clearTimeout;

  const rafs = [];
  const timers = new Map();
  let timerSeq = 1;
  let now = 100;
  let gcsCalls = 0;
  let rectCalls = 0;
  let curRadius = '16px';
  let roCb = null;

  globalThis.document = doc;
  globalThis.requestAnimationFrame = (cb) => { rafs.push(cb); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.performance = { now: () => now };
  globalThis.devicePixelRatio = 1;
  globalThis.getComputedStyle = () => { gcsCalls++; return { borderTopLeftRadius: curRadius }; };
  globalThis.ResizeObserver = class {
    constructor(cb) { roCb = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.setTimeout = (fn, ms) => { const id = timerSeq++; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = (id) => { timers.delete(id); };

  const baseRect = { left: 100, top: 760, width: 420, height: 96, right: 520, bottom: 856 };
  const composerCard = makeEl('div', { class: 'surface-composer-card', 'data-ag-cs-prism-box': '1' }, baseRect);
  composerCard.getBoundingClientRect = () => { rectCalls++; return baseRect; };
  boxes.push(composerCard);

  let minGap = 0;
  const ctl = createPrismRimCanvasController({
    isDestroyed: () => false,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getMinFrameGapMs: () => minGap,
    getAmbientIntensity: () => 1,
    getAccentTone: () => 'default',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); },
    runGuardedMut: (fn) => fn(),
  });

  try {
    // 1) 初始挂载 canvas 默认 display:none（0x0，绝不留幽灵合成层）
    ctl.mountNewBoxes();
    const cv = composerCard.querySelector('.ag-cs-prism-rim-cv');
    assert.ok(cv);
    assert.equal(cv.width, 0);
    assert.equal(cv.style.display, 'none', 'Initial 0x0 rim canvas must start with display:none');

    // 首次激活绘制恢复 display=''，仅读取 1 次 rect 与 1 次 borderRadius
    ctl.onPointerMove({ clientX: 260, clientY: 770, target: composerCard });
    while (rafs.length) rafs.shift()(now += 16);
    assert.equal(cv.style.display, '', 'Active paint must restore display=""');
    assert.ok(cv.width > 0 && cv.height > 0);
    const rectAfterInit = rectCalls;
    const gcsAfterInit = gcsCalls;

    // 2) 有 ResizeObserver 时，盒内连续移动跨过 >64ms 不再触发定时 getBoundingClientRect 或重复 getComputedStyle
    for (let i = 1; i <= 5; i++) {
      now += 80;
      ctl.onPointerMove({ clientX: 260 + i * 8, clientY: 770, target: composerCard });
      while (rafs.length) rafs.shift()(now);
    }
    assert.equal(rectCalls, rectAfterInit, 'Timed 64ms getBoundingClientRect must stay disabled when ResizeObserver is active');
    assert.equal(gcsCalls, gcsAfterInit, 'borderRadius must stay cached across frames without redundant getComputedStyle');

    // 3) 限帧等待期间走 setTimeout，不空转 requestAnimationFrame
    minGap = 20;
    now += 4;
    ctl.onPointerMove({ clientX: 330, clientY: 770, target: composerCard });
    assert.equal(rafs.length, 1);
    rafs.shift()(now); // < minGap -> schedules setTimeout, 0 extra rAF
    assert.equal(rafs.length, 0, 'Throttled frame must NOT spin schedRaf()');
    const gapEntry = [...timers.entries()].find(([, t]) => t.ms < 100);
    assert.ok(gapEntry, 'Throttled wait must arm short setTimeout');
    timers.delete(gapEntry[0]);
    now += 22;
    gapEntry[1].fn();
    assert.equal(rafs.length, 1, 'Gap timer expiration schedules single repaint rAF');
    rafs.shift()(now);
    minGap = 0;

    // 4) 移出远区并经历 1800ms 空闲收缩：0x0 清零并设 display:none，之后远区跨越 >1500ms 移动 0 rAF、0 rect
    ctl.onPointerMove({ clientX: 10, clientY: 10, target: doc.documentElement });
    while (rafs.length) rafs.shift()(now += 16);
    const idleEntry = [...timers.entries()].find(([, t]) => t.ms === 1800);
    assert.ok(idleEntry, 'Cleared rim must arm 1800ms VRAM reclamation timer');
    timers.delete(idleEntry[0]);
    idleEntry[1].fn();
    assert.equal(cv.width, 0);
    assert.equal(cv.height, 0);
    assert.equal(cv.style.display, 'none', 'Idle 0x0 shrink must set display:none to eliminate ghost compositor layer');

    now += 2500;
    for (let i = 0; i < 6; i++) {
      now += 400;
      ctl.onPointerMove({ clientX: 10 + i * 5, clientY: 10, target: doc.documentElement });
    }
    assert.equal(rafs.length, 0, 'farIdle past 1500ms must schedule 0 rAF');
    assert.equal(rectCalls, rectAfterInit, 'farIdle past 1500ms must trigger 0 getBoundingClientRect');

    // 5) ResizeObserver 通知后失效圆角与矩形缓存，再次移入立刻恢复 display='' 并读取新圆角
    curRadius = '12px';
    roCb([]);
    ctl.onPointerMove({ clientX: 280, clientY: 770, target: composerCard });
    while (rafs.length) rafs.shift()(now += 16);
    assert.equal(cv.style.display, '', 'Re-entering box after idle shrink must restore display=""');
    assert.ok(gcsCalls > gcsAfterInit, 'ResizeObserver must refresh cached borderRadius');
    assert.ok(rectCalls > rectAfterInit, 'ResizeObserver must refresh cached rect');
  } finally {
    ctl.teardown();
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.performance = prevPerf;
    globalThis.getComputedStyle = prevGcs;
    globalThis.devicePixelRatio = prevDpr;
    globalThis.ResizeObserver = prevRo;
    globalThis.setTimeout = prevSetT;
    globalThis.clearTimeout = prevClrT;
  }
});

test('prism-rim-canvas 切页回流剪枝：侧边栏清 ptr、!ptrIn 零 getComputedStyle、mountNewBoxes 零空 rAF 与 markDirty(true) 延帧', () => {
  const { doc, boxes, makeEl } = createMockRimDom();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;
  const prevGcs = globalThis.getComputedStyle;
  const prevDpr = globalThis.devicePixelRatio;

  const rafs = new Map();
  let rafSeq = 1;
  let cancelledIds = [];
  let now = 200;
  let gcsCalls = 0;

  globalThis.document = doc;
  globalThis.requestAnimationFrame = (cb) => { const id = rafSeq++; rafs.set(id, cb); return id; };
  globalThis.cancelAnimationFrame = (id) => { cancelledIds.push(id); rafs.delete(id); };
  globalThis.performance = { now: () => now };
  globalThis.devicePixelRatio = 1;
  globalThis.getComputedStyle = () => { gcsCalls++; return { borderTopLeftRadius: '18px' }; };

  const sidebarRow = makeEl('div', { 'data-testid': 'conversation-row-sidebar' }, { left: 0, top: 40, width: 220, height: 34, right: 220, bottom: 74 });
  sidebarRow.closest = (sel) => (String(sel).includes('conversation-row-sidebar') ? sidebarRow : null);
  const boxA = makeEl('div', { class: 'surface-composer-card', 'data-ag-cs-prism-box': '1' }, { left: 100, top: 760, width: 420, height: 96, right: 520, bottom: 856 });
  boxes.push(boxA);

  const ctl = createPrismRimCanvasController({
    isDestroyed: () => false,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => 1,
    getAccentTone: () => 'default',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); },
    runGuardedMut: (fn) => fn(),
  });

  const drainRafs = () => {
    for (const [id, cb] of [...rafs.entries()]) { rafs.delete(id); cb(now += 16); }
  };

  try {
    // 1) 初始指针未进入：mountNewBoxes() 与 rescanNow() 均应触发 0 次 getComputedStyle 且不调度空 rAF
    ctl.mountNewBoxes();
    assert.equal(gcsCalls, 0, '!ptrIn 时 mountNewBoxes() 严禁触发 getComputedStyle');
    assert.equal(rafs.size, 0, '!ptrIn 且无高亮残余时 mountNewBoxes() 严禁调度空 rAF');

    ctl.rescanNow();
    assert.equal(gcsCalls, 0, '!ptrIn 时 rescanNow() 严禁触发 getComputedStyle');

    // 2) 指针移入侧边栏行：无条件将 ptr 重置为 (-9999, -9999)
    ctl.onPointerMove({ clientX: 260, clientY: 770, target: boxA });
    drainRafs();
    assert.equal(gcsCalls, 1, '指针进入后懒读取 1 次 borderTopLeftRadius');
    ctl.onPointerMove({ clientX: 60, clientY: 50, target: sidebarRow });
    assert.deepEqual(ctl.getLastPointerPos(), { x: -9999, y: -9999 }, '进入侧边栏后必须重置 ptr 为 (-9999, -9999)');
    drainRafs(); // 清空最后一帧高亮

    // 3) 切页挂载新输入框：!ptrIn 时 0 getComputedStyle 且 0 空 rAF
    boxes.length = 0;
    const boxB = makeEl('div', { class: 'surface-composer-card', 'data-ag-cs-prism-box': '1' }, { left: 100, top: 760, width: 420, height: 96, right: 520, bottom: 856 });
    boxes.push(boxB);
    const gcsBeforeSwap = gcsCalls;
    ctl.mountNewBoxes();
    assert.equal(gcsCalls, gcsBeforeSwap, '切页挂新盒体时 !ptrIn 必须触发 0 次 getComputedStyle');
    assert.equal(rafs.size, 0, '切页且无残余高亮时 mountNewBoxes() 必须调度 0 次 rAF');

    // 4) markDirty(true) 取消已有同帧 prismRaf 并顺延至下一帧
    ctl.onPointerMove({ clientX: 260, clientY: 770, target: boxB });
    assert.equal(rafs.size, 1, '指针移入应排队 1 个 prismRaf');
    const firstId = [...rafs.keys()][0];
    cancelledIds = [];
    ctl.markDirty(true);
    assert.ok(cancelledIds.includes(firstId), 'markDirty(true) 必须取消同帧挂起 prismRaf');
    assert.equal(rafs.size, 1, 'markDirty(true) 必须重排到下一帧 rAF');

    // 执行延后帧：懒补读 1 次 borderTopLeftRadius 并正常绘制
    drainRafs();
    assert.equal(gcsCalls, gcsBeforeSwap + 1, '延后帧绘制时应懒补读一次新盒体圆角并缓存');
  } finally {
    ctl.teardown();
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.performance = prevPerf;
    globalThis.getComputedStyle = prevGcs;
    globalThis.devicePixelRatio = prevDpr;
  }
});

test('data-ag-cs-prism-reflect="top" 对称顶部同源棱镜反射：物理光学、6套accent/mono降权、动态挂载0ms拾取与移除零泄漏、CSS降级', () => {
  const { doc, html, boxes, makeEl } = createMockRimDom();
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;
  const prevDpr = globalThis.devicePixelRatio;
  const prevBus = globalThis.__agDomBus;
  const prevSync = globalThis.__agPrismRimSync;

  const rafs = [];
  let now = 100;
  let dark = true;
  let accent = 'follow';
  const observedSz = new Set();
  const unsubSzCalls = [];

  globalThis.document = doc;
  globalThis.requestAnimationFrame = (cb) => { rafs.push(cb); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.performance = { now: () => now };
  globalThis.devicePixelRatio = 1;
  globalThis.__agDomBus = {
    getAdaptiveDprCap: () => 1.5,
    observeSize: (el) => {
      observedSz.add(el);
      return () => { observedSz.delete(el); unsubSzCalls.push(el); };
    },
  };

  // 先挂载主输入框（在周期表上方：y=260..356）
  const composerCard = makeEl(
    'div',
    { class: 'surface-composer-card', 'data-ag-cs-prism-box': '1' },
    { left: 100, top: 260, width: 640, height: 96, right: 740, bottom: 356 }
  );
  boxes.push(composerCard);

  const ctl = createPrismRimCanvasController({
    isDestroyed: () => false,
    isDarkTheme: () => dark,
    motionReduced: () => false,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => 1,
    getAccentTone: () => accent,
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); },
    runGuardedMut: (fn) => fn(),
  });

  const drainRafs = () => { while (rafs.length) rafs.shift()(now += 16); };

  try {
    assert.equal(typeof globalThis.__agPrismRimSync, 'function', '初始化后必须导出轻量只读 hook __agPrismRimSync');

    // 先建立活跃指针（停留在上方输入框中部 y=320）
    ctl.mountNewBoxes();
    ctl.onPointerMove({ clientX: 420, clientY: 320, target: composerCard });
    drainRafs();

    // 1) 动态挂载周期表节点（位于输入框下方 y=366..596），通过 __agPrismRimSync() 0ms 立即拾取并渲染（无需再动鼠标）
    const scaleOps = [];
    const gradStops = [];
    const origCreateEl = doc.createElement;
    doc.createElement = (tag) => {
      const el = origCreateEl(tag);
      if (tag === 'canvas' && el._ctx) {
        const origRadial = el._ctx.createRadialGradient;
        const origLinear = el._ctx.createLinearGradient;
        el._ctx.scale = (...a) => scaleOps.push(a);
        el._ctx.createRadialGradient = (...a) => {
          origRadial(...a);
          const stops = [];
          gradStops.push({ kind: 'radial', args: a, stops });
          return { addColorStop: (o, c) => stops.push([o, c]) };
        };
        el._ctx.createLinearGradient = (...a) => {
          origLinear(...a);
          const stops = [];
          gradStops.push({ kind: 'linear', args: a, stops });
          return { addColorStop: (o, c) => stops.push([o, c]) };
        };
      }
      return el;
    };

    const topCard = makeEl(
      'div',
      { class: 'ag-pp2d-shell', 'data-ag-cs-prism-box': '1', 'data-ag-cs-prism-reflect': 'top' },
      { left: 100, top: 366, width: 640, height: 230, right: 740, bottom: 596 }
    );
    boxes.push(topCard);
    globalThis.__agPrismRimSync();
    drainRafs();

    const topCv = topCard.querySelector('.ag-cs-prism-rim-cv');
    assert.ok(topCv, '动态挂载 reflect="top" 节点后 __agPrismRimSync() 必须 0ms 立即挂载 canvas');
    assert.equal(topCard.getAttribute('data-ag-cs-prism-cv'), '1');
    assert.equal(observedSz.has(topCard), true, '新节点必须立即纳入尺寸监听');

    const strokeInit = topCv._ctx.ops.find((op) => op[0] === 'stroke');
    assert.ok(strokeInit, '无需再次移动鼠标，挂载后首帧即应绘制顶缘棱镜彩线');
    assert.equal(strokeInit[1], 1.15, '顶缘反射线宽应为 1.15*dpr');
    assert.ok(Math.abs(strokeInit[2] - 0.46) < 0.001, `距顶<=150px 时 aR 应为 0.46，实得 ${strokeInit[2]}`);
    const trStroke = topCv._ctx.ops.find((op) => op[0] === 'translate');
    assert.equal(trStroke[2], -16, '顶缘棱镜渐变圆心 y 必须位于顶外 -16*dpr');
    assert.ok(scaleOps.length >= 1 && Math.abs(scaleOps[0][1] - 16 / (240 * 1.15 * 0.72)) < 0.01, '顶部环境光晕必须以 16*dpr 高度椭圆柔和漫射');
    assert.ok(gradStops.some((g) => g.kind === 'radial' && g.stops.some(([, c]) => String(c).includes('255,255,255'))), '暗室顶部环境光晕应为柔白');

    // 确认 destination-in 线性渐变自顶向下 (0, 0) -> (0, h)
    const linOp = topCv._ctx.ops.find((op) => op[0] === 'linear');
    assert.deepEqual(linOp, ['linear', 0, 0, 0, topCv.height], '顶缘反射必须用自顶向下 0->h 线性渐变裁切');

    // 2) 同主题连续水平移动鼠标 3 次 -> 渐变 100% 复用（0 新增渐变分配）
    const gradsAfterInit = gradStops.length;
    for (let i = 1; i <= 3; i++) {
      ctl.onPointerMove({ clientX: 280 + i * 80, clientY: 306, target: composerCard });
      drainRafs();
    }
    assert.equal(gradStops.length, gradsAfterInit, '顶缘反射连续移动鼠标必须 100% 复用缓存渐变');

    // 3) 距顶 150->340px 线性衰减校验（ly = -245 -> ot = 245 -> 衰减 0.5 -> aR = 0.23）
    topCv._ctx.ops.length = 0;
    ctl.onPointerMove({ clientX: 420, clientY: 366 - 245, target: composerCard });
    drainRafs();
    const strokeMid = topCv._ctx.ops.find((op) => op[0] === 'stroke');
    assert.ok(strokeMid && Math.abs(strokeMid[2] - 0.23) < 0.005, `距顶 245px 时 aR 应衰减至 ~0.23，实得 ${strokeMid?.[2]}`);

    // 4) 超出顶外 -340px（y = 366 - 350 = 16）-> 不命中、清空画布
    topCv._ctx.ops.length = 0;
    ctl.onPointerMove({ clientX: 420, clientY: 16, target: doc.documentElement });
    drainRafs();
    assert.equal(topCv._ctx.ops.some((op) => op[0] === 'stroke'), false, '超出顶外 -340px 时不得绘制');

    // 5) mono 降权 0.58 + 昼光柔蓝环境光晕校验
    accent = 'mono';
    dark = false;
    topCv._ctx.ops.length = 0;
    gradStops.length = 0;
    ctl.onPointerMove({ clientX: 420, clientY: 310, target: composerCard });
    drainRafs();
    const strokeMono = topCv._ctx.ops.find((op) => op[0] === 'stroke');
    assert.ok(strokeMono && Math.abs(strokeMono[2] - 0.46 * 0.58) < 0.002, `mono 模式 aR 应按 0.58 降权至 ~0.2668，实得 ${strokeMono?.[2]}`);
    assert.ok(gradStops.some((g) => g.kind === 'radial' && g.stops.some(([, c]) => String(c).includes('59,130,246'))), '昼光顶部环境光晕应为柔蓝 (59,130,246)');

    // 6) rimOff() 门控（motion=off）下 invalidateMetrics 立即回收画布，且后续移动指针 0 rAF 0 绘制
    html.setAttribute('data-ag-cs-motion', 'off');
    ctl.invalidateMetrics();
    assert.equal(topCv.width, 0, 'rimOff() 时 invalidateMetrics 必须将顶部反射画布收缩为 0x0');
    ctl.onPointerMove({ clientX: 430, clientY: 310, target: composerCard });
    assert.equal(rafs.length, 0, 'rimOff() 时指针移动不得调度 rAF');
    drainRafs();
    assert.equal(topCv.width, 0, 'rimOff() 时顶部反射画布必须保持 0x0');
    html.setAttribute('data-ag-cs-motion', 'ultra');

    // 7) 关闭开始移除 data-ag-cs-prism-box（节点仍在做抽屉收拢动画）-> __agPrismRimSync() 0ms 摘除 canvas 并释放尺寸监听，零残影零泄漏
    topCard.removeAttribute('data-ag-cs-prism-box');
    globalThis.__agPrismRimSync();
    assert.equal(topCard.querySelector('.ag-cs-prism-rim-cv'), null, '移除 data-ag-cs-prism-box 后必须 0ms 摘除 canvas 防收拢残影');
    assert.equal(topCard.hasAttribute('data-ag-cs-prism-cv'), false, '移除后必须清理 data-ag-cs-prism-cv');
    assert.equal(observedSz.has(topCard), false, '移除后必须同步解绑 bus.observeSize 零泄漏');
    assert.ok(unsubSzCalls.includes(topCard), '必须实际调用 observeSize 返回的清理函数');

    // 8) 再次动态挂回并通过 markDirty()（模拟 ui-runtime 监听 data-ag-pp-open="1"）也能 0ms 自动拾取
    topCard.setAttribute('data-ag-cs-prism-box', '1');
    ctl.markDirty();
    drainRafs();
    assert.ok(topCard.querySelector('.ag-cs-prism-rim-cv'), 'markDirty() 触发时必须立即拾取新挂入的 reflect="top" 节点');
  } finally {
    ctl.teardown();
    assert.equal(globalThis.__agPrismRimSync, undefined, 'teardown() 必须清除 __agPrismRimSync 零泄漏');
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.performance = prevPerf;
    globalThis.devicePixelRatio = prevDpr;
    if (prevBus === undefined) delete globalThis.__agDomBus; else globalThis.__agDomBus = prevBus;
    if (prevSync !== undefined) globalThis.__agPrismRimSync = prevSync;
  }

  // style.css 对称降级与样式契约校验（100% ASCII，0 :has(）
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.ok(
    css.includes('& [data-ag-cs-prism-reflect="top"]:not([data-ag-cs-prism-cv="1"])::before{') &&
      css.includes('clip-path:inset(0 0 52% 0);background:radial-gradient(240px circle at var(--ag-px,-9999px) -16px,var(--_ps));mask-image:linear-gradient(180deg,#000,#000000AD 22%,#0000 48%)'),
    'style.css 必须对称补齐 [data-ag-cs-prism-reflect="top"] 无 Canvas CSS 降级'
  );
  assert.ok(
    css.includes('& [data-ag-cs-prism-reflect="top"]>.ag-cs-prism-rim-cv,& .surface-composer-card>.ag-cs-prism-rim-cv,& [data-ag-cs-prism-reflect="bottom"]>.ag-cs-prism-rim-cv{'),
    'style.css 必须为 reflect="top" 挂载共享 .ag-cs-prism-rim-cv 定位样式且不破坏既有 bottom 选择器契约'
  );
  assert.ok(
    css.includes('html[data-ag-cs-style][data-ag-cs-composer="off"] [data-ag-cs-prism-reflect="top"]>.ag-cs-prism-rim-cv'),
    'style.css 必须在 composer="off" 时同步隐藏 top 反射 canvas'
  );
  assert.equal(css.includes(':has('), false, 'style.css 必须 0 :has(');
  assert.equal(/[^\x09\x0a\x0d\x20-\x7e]/.test(css), false, 'style.css 必须 100% ASCII');
});
