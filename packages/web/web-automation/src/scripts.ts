/** Pure builders and parsers for scripts executed by `ego-browser nodejs`. */

export const RESULT_MARKER = '@@GAIA_WEB_RESULT@@'
export const WORKER_EXIT_MARKER = '@@GAIA_WORKER_EXIT@@'

const TAB_MAP_JS = 'tabs.map(t => ({ label: String(t && t.label || \'\'), title: String(t && t.title || \'\'), url: String(t && t.url || \'\'), active: Boolean(t && t.active) })).filter(t => t.label)'

/** Validate an http(s) URL without embedded credentials. */
export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

const TAB_HELPERS_JS = `async function __gaiaTabs(task) {
  const tabs = await task.tabs();
  return Array.isArray(tabs) ? ${TAB_MAP_JS} : [];
}

function __gaiaTargetLabel(tabs, requested) {
  if (requested && tabs.some(t => t.label === requested)) return requested;
  const active = tabs.find(t => t.active && t.label);
  if (active) return active.label;
  return (tabs[0] && tabs[0].label) || requested || 'p1';
}
`

const OPEN_SPACE_JS = `async function __gaiaSpaceByName(name) {
  const list = await listTaskSpaces();
  const found = Array.isArray(list) ? list.find(s => s && s.name === name) : undefined;
  let task;
  if (!found) task = await createTaskSpace(name);
  else if (found.ownership === 'user') task = await claimTaskSpace(name);
  else if (found.ownership === 'agentDelegatedToUser') task = await takeOverTaskSpace(name);
  else task = await useTaskSpace(name);
  if (!task || typeof task !== 'object' || task.error || typeof task.page !== 'function') {
    const msg = (task && (task.error_code || task.error)) || 'task space unavailable';
    throw new Error(String(msg));
  }
  return task;
}

${TAB_HELPERS_JS}
`

function wrapToolScript(body: string): string {
  // ego nodejs rewrites top-level `await <call>()` only; `await (async()=>...)()` fails with "await is not defined".
  return `async function __gaiaRun() {
${OPEN_SPACE_JS}
${body}
}
try {
  const value = await __gaiaRun();
  process.stdout.write('\\n' + ${JSON.stringify(RESULT_MARKER)} + JSON.stringify({ ok: true, value }) + '\\n');
} catch (err) {
  const code = err && typeof err === 'object' ? (err.error_code || null) : null;
  process.stdout.write('\\n' + ${JSON.stringify(RESULT_MARKER)} + JSON.stringify({ ok: false, error: String((err && (err.message || err)) || 'unknown ego error'), code }) + '\\n');
}
`
}

/** Build a `web_open` round script. */
export function buildWebOpenScript(args: { spaceName: string; url: string; pageLabel?: string | undefined }): string {
  const space = JSON.stringify(args.spaceName)
  const url = JSON.stringify(args.url)
  const requested = JSON.stringify(args.pageLabel ?? null)
  return wrapToolScript(`    const task = await __gaiaSpaceByName(${space});
    const tabsBefore = await __gaiaTabs(task);
    const pageLabel = __gaiaTargetLabel(tabsBefore, ${requested});
    const page = task.page(pageLabel);
    await page.goto(${url});
    let finalUrl = ${url};
    let title = '';
    try { finalUrl = String(await page.url() || finalUrl); } catch {}
    try { title = String(await page.title() || ''); } catch {}
    const tabs = await __gaiaTabs(task);
    return { spaceName: String(task.name || ${space}), pageLabel: String(page.label || pageLabel), url: finalUrl, title, tabs };`)
}

/**
 * ego `page.evaluate` evaluates strings as page expressions and awaits promises, so passing a bare
 * arrow/function source (`() => ...`) returns the function itself (serialized as `{}`) without running it.
 * Wrap function-expression strings as an IIFE call; pass plain expressions through unchanged.
 */
export function toPageEvaluateExpression(code: string): string {
  const trimmed = code.trim()
  if (isFunctionLikeSource(trimmed)) return `(${trimmed})()`
  return trimmed
}

function isFunctionLikeSource(source: string): boolean {
  if (/^(?:async\s+)?function\b/.test(source)) return true
  if (/^async\s+[A-Za-z_$][\w$]*\s*=>/.test(source)) return true
  if (/^[A-Za-z_$][\w$]*\s*=>/.test(source)) return true
  if (!/^(?:async\s*)?\(/.test(source)) return false
  const openIdx = source.indexOf('(')
  let depth = 0
  let quote: string | null = null
  for (let i = openIdx; i < source.length; i++) {
    const ch = source.charAt(i)
    if (quote) {
      if (ch === '\\') { i++; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return source.slice(i + 1).trimStart().startsWith('=>')
    }
  }
  return false
}

/** Build a `web_evaluate` round script (page-context JS only, never local Node code_run). */
export function buildWebEvaluateScript(args: {
  spaceName: string
  code: string
  pageLabel?: string | undefined
  timeoutMs: number
  maxChars: number
}): string {
  const space = JSON.stringify(args.spaceName)
  const src = JSON.stringify(toPageEvaluateExpression(args.code))
  const requested = JSON.stringify(args.pageLabel ?? null)
  const timeoutMs = Math.max(1000, Math.floor(args.timeoutMs))
  const maxChars = Math.max(500, Math.floor(args.maxChars))
  return wrapToolScript(`    const task = await __gaiaSpaceByName(${space});
    const tabsBefore = await __gaiaTabs(task);
    const pageLabel = __gaiaTargetLabel(tabsBefore, ${requested});
    const page = task.page(pageLabel);
    let timer;
    let raw;
    try {
      raw = await Promise.race([
        page.evaluate(${src}),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('evaluate timed out after ${timeoutMs}ms')), ${timeoutMs});
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    let text;
    if (typeof raw === 'string') text = raw;
    else {
      try { text = JSON.stringify(raw === undefined ? null : raw, null, 2); } catch { text = String(raw); }
      if (typeof text !== 'string') text = String(raw);
    }
    const maxChars = ${maxChars};
    const truncated = text.length > maxChars;
    const valueText = truncated ? text.slice(0, maxChars) : text;
    let finalUrl = '';
    let title = '';
    try { finalUrl = String(await page.url() || ''); } catch {}
    try { title = String(await page.title() || ''); } catch {}
    const tabs = await __gaiaTabs(task);
    return { valueText, truncated, url: finalUrl, title, spaceName: String(task.name || ${space}), pageLabel: String(page.label || pageLabel), tabs };`)
}

/** Build a `web_snapshot` round script using ego's semantic page snapshot. */
export function buildWebSnapshotScript(args: {
  spaceName: string
  pageLabel?: string | undefined
  maxChars: number
}): string {
  const space = JSON.stringify(args.spaceName)
  const requested = JSON.stringify(args.pageLabel ?? null)
  const maxChars = Math.max(1000, Math.floor(args.maxChars))
  return wrapToolScript(`    const task = await __gaiaSpaceByName(${space});
    const tabsBefore = await __gaiaTabs(task);
    const pageLabel = __gaiaTargetLabel(tabsBefore, ${requested});
    const page = task.page(pageLabel);
    const snap = await page.snapshot();
    let text = typeof snap === 'string' ? snap : JSON.stringify(snap, null, 2);
    const truncated = text.length > ${maxChars};
    if (truncated) text = text.slice(0, ${maxChars});
    let finalUrl = '';
    let title = '';
    try { finalUrl = String(await page.url() || ''); } catch {}
    try { title = String(await page.title() || ''); } catch {}
    const tabs = await __gaiaTabs(task);
    return { text, truncated, url: finalUrl, title, spaceName: String(task.name || ${space}), pageLabel: String(page.label || pageLabel), tabs };`)
}

/**
 * Page-context console collector. The buffer lives on `window` and mirrors into `sessionStorage` so a
 * same-origin navigation keeps the log; the hook itself dies with the document, so every call re-arms it.
 */
const CONSOLE_COLLECT_JS = `(() => {
  const KEY = '__gaiaConsoleLog';
  const CAP = 200;
  const LIMIT = __LIMIT__;
  const PEEK = __PEEK__ === 1;
  if (!window.__gaiaConsoleBuf) {
    let saved = [];
    try { saved = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch (e) { saved = []; }
    window.__gaiaConsoleBuf = Array.isArray(saved) ? saved : [];
  }
  const buf = window.__gaiaConsoleBuf;
  const persist = () => {
    try { sessionStorage.setItem(KEY, JSON.stringify(buf.slice(-CAP))); } catch (e) {}
  };
  if (!window.__gaiaConsoleHooked) {
    window.__gaiaConsoleHooked = true;
    const fmt = (a) => {
      if (typeof a === 'string') return a;
      try { return JSON.stringify(a); } catch (e) { return String(a); }
    };
    const push = (level, args) => {
      try {
        let text = '';
        for (let i = 0; i < args.length; i++) text += (i ? ' ' : '') + fmt(args[i]);
        buf.push({ level: level, text: text.slice(0, 500), at: Date.now() });
        if (buf.length > CAP * 2) buf.splice(0, buf.length - CAP);
        persist();
      } catch (e) {}
    };
    ['error', 'warn', 'info'].forEach((level) => {
      const orig = console[level];
      console[level] = function () {
        push(level, arguments);
        if (typeof orig === 'function') return orig.apply(console, arguments);
      };
    });
    window.addEventListener('error', (e) => push('pageerror', [(e && (e.message || (e.error && e.error.message))) || 'script error']));
    window.addEventListener('unhandledrejection', (e) => {
      const r = e && e.reason;
      push('pageerror', ['unhandledrejection ' + ((r && (r.message || String(r))) || '')]);
    });
  }
  const out = buf.slice(-LIMIT);
  if (!PEEK) { buf.length = 0; persist(); }
  return { messages: out, url: location.href, title: document.title };
})()`

/** Build a `web_console` round script: arm the page console hook and drain what it collected. */
export function buildWebConsoleScript(args: {
  spaceName: string
  pageLabel?: string | undefined
  limit: number
  peek: boolean
}): string {
  const space = JSON.stringify(args.spaceName)
  const requested = JSON.stringify(args.pageLabel ?? null)
  const limit = Math.min(200, Math.max(1, Math.floor(args.limit)))
  const collector = JSON.stringify(
    CONSOLE_COLLECT_JS
      .replace('__LIMIT__', String(limit))
      .replace('__PEEK__', args.peek ? '1' : '0'),
  )
  return wrapToolScript(`    const task = await __gaiaSpaceByName(${space});
    const tabsBefore = await __gaiaTabs(task);
    const pageLabel = __gaiaTargetLabel(tabsBefore, ${requested});
    const page = task.page(pageLabel);
    const raw = await page.evaluate(${collector});
    const data = raw && typeof raw === 'object' ? raw : {};
    const messages = Array.isArray(data.messages) ? data.messages.map(m => ({
      level: String((m && m.level) || 'log'),
      text: String((m && m.text) || '').slice(0, 500),
      at: Number((m && m.at) || 0),
    })).slice(-${limit}) : [];
    let finalUrl = String(data.url || '');
    let title = String(data.title || '');
    try { finalUrl = String(await page.url() || finalUrl); } catch {}
    try { title = String(await page.title() || title); } catch {}
    const tabs = await __gaiaTabs(task);
    return { messages, url: finalUrl, title, spaceName: String(task.name || ${space}), pageLabel: String(page.label || pageLabel), tabs };`)
}

function clampScale(value: number): number {
  return Math.min(3, Math.max(1, Math.floor(value)))
}

const VIEW_METRICS_EXPR = '(function(){return {w: window.innerWidth, h: window.innerHeight, x: window.scrollX, y: window.scrollY};})()'

/** Output pixel ceiling for a density-boosted capture; measured need is the ~430 CSS px preview column. */
export const CAPTURE_MAX_WIDTH = 2048

/**
 * Adds a `clip` to CDP capture params so the picture is rendered at `scale`x pixel density without
 * changing layout, capped so a wide ego window cannot stream megabyte frames. Measured on ego lite
 * 0.6.6.28: clip coordinates are document-space and an off-screen region comes back unpainted, so the
 * origin must follow the current scroll position, and a failed viewport read must fall back to the
 * clip-less capture rather than a blank frame.
 */
const CAPTURE_SCALE_JS = `async function __gaiaCaptureParams(page, base, scale) {
  if (!(scale > 1)) return base;
  // Panel is ~430 CSS px wide; beyond this the extra pixels cost capture time and bandwidth nobody sees.
  const MAXW = ${CAPTURE_MAX_WIDTH};
  let timer;
  try {
    const view = await Promise.race([
      page.evaluate(${JSON.stringify(VIEW_METRICS_EXPR)}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('viewport read timed out')), 1200); }),
    ]);
    if (view && view.w > 0 && view.h > 0) {
      let density = scale;
      if (view.w * density > MAXW) density = MAXW / view.w;
      // A wide window already carries more pixels than the panel can show; never resample downward.
      if (density > 1) {
        const rounded = Math.round(density * 100) / 100;
        return Object.assign({}, base, { clip: { x: view.x || 0, y: view.y || 0, width: view.w, height: view.h, scale: rounded } });
      }
    }
  } catch {} finally { if (timer) clearTimeout(timer); }
  return base;
}
`

/** Build a `web_screenshot` round script; the Host decodes the base64 payload and writes it to disk. */
export function buildWebScreenshotScript(args: {
  spaceName: string
  pageLabel?: string | undefined
  format: 'png' | 'jpeg'
  quality: number
  scale?: number | undefined
}): string {
  const space = JSON.stringify(args.spaceName)
  const requested = JSON.stringify(args.pageLabel ?? null)
  const format = JSON.stringify(args.format)
  const quality = Math.min(90, Math.max(30, Math.floor(args.quality)))
  const scale = clampScale(args.scale ?? 1)
  return wrapToolScript(`    ${CAPTURE_SCALE_JS.replace(/\n/g, '\n    ')}const task = await __gaiaSpaceByName(${space});
    const tabsBefore = await __gaiaTabs(task);
    const pageLabel = __gaiaTargetLabel(tabsBefore, ${requested});
    const page = task.page(pageLabel);
    // Default surface only: measured on ego lite 0.6.6.28, fromSurface:false yields a blank image.
    const params = await __gaiaCaptureParams(page, { format: ${format}, quality: ${quality} }, ${scale});
    const shot = await page.cdp('Page.captureScreenshot', params, { timeout: 8000 });
    const data = shot && typeof shot.data === 'string' ? shot.data : '';
    if (!data) throw new Error('ego lite returned no screenshot data');
    let finalUrl = '';
    let title = '';
    try { finalUrl = String(await page.url() || ''); } catch {}
    try { title = String(await page.title() || ''); } catch {}
    const tabs = await __gaiaTabs(task);
    return { data, url: finalUrl, title, spaceName: String(task.name || ${space}), pageLabel: String(page.label || pageLabel), tabs };`)
}

export type ParsedToolOutcome =
  | { ok: true; value: unknown }
  | { ok: false; error: string; code: string | null }

/** Extract the sentinel-delimited JSON result from a script's stdout. */
export function parseToolResult(stdout: string): ParsedToolOutcome {
  const idx = stdout.lastIndexOf(RESULT_MARKER)
  if (idx < 0) throw new Error('ego script produced no result marker')
  const line = stdout.slice(idx + RESULT_MARKER.length).split(/\r?\n/, 1)[0] ?? ''
  const parsed: unknown = JSON.parse(line)
  if (!parsed || typeof parsed !== 'object') throw new Error('malformed ego result marker')
  const record = parsed as Record<string, unknown>
  if (record.ok === true) return { ok: true, value: record.value }
  return {
    ok: false,
    error: typeof record.error === 'string' ? record.error : 'unknown ego error',
    code: typeof record.code === 'string' ? record.code : null,
  }
}

/**
 * Long-lived passive preview worker.
 *
 * Safety invariants (all verified in Spike):
 * - never creates a TaskSpace and never calls task.finish (passive observer only);
 * - never steals control when user is in control (`agentDelegatedToUser` reported as status);
 * - uses request/response screenshots (no shared `page.events()` drain race);
 * - exits when Host asks (`stop:true`), after 5 consecutive failed POSTs, or on 30-minute TTL;
 * - never uses `console.log` or mutates `process.env` inside the shared embedded VM.
 */
export function buildPreviewWorkerScript(args: {
  port: number
  token: string
  spaceName: string
  pageLabel: string | null
  intervalMs: number
  quality: number
  scale?: number | undefined
}): string {
  const scale = clampScale(args.scale ?? 1)
  return `const PORT = ${Math.floor(args.port)};
const TOKEN = ${JSON.stringify(args.token)};
const SPACE = ${JSON.stringify(args.spaceName)};
const INIT_LABEL = ${JSON.stringify(args.pageLabel)};
const INTERVAL = ${Math.max(80, Math.floor(args.intervalMs))};
const QUALITY = ${Math.min(90, Math.max(30, Math.floor(args.quality)))};
const SCALE = ${scale};
const DEADLINE = Date.now() + 30 * 60 * 1000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let stop = false;
let reason = 'host-stop';

${TAB_HELPERS_JS}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' timed out after ' + ms + 'ms')), ms);
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

async function post(payload) {
  const res = await fetch('http://127.0.0.1:' + PORT + '/ingest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error('ingest HTTP ' + res.status);
  return res.json();
}

let desiredLabel = INIT_LABEL;
let desiredSpace = SPACE;

${CAPTURE_SCALE_JS}
async function main() {
  let lastOkAt = Date.now();
  let lastFrameSentAt = 0;
  let lastData = '';
  let lastUrl = '';
  let lastListAt = 0;
  let spacesCache = [];
  let loops = 0;

  while (!stop && Date.now() < DEADLINE && Date.now() - lastOkAt < 30000) {
    loops++;
    try {
      if (Date.now() - lastListAt > 1000) {
        const list = await withTimeout(listTaskSpaces(), 8000, 'listTaskSpaces');
        spacesCache = Array.isArray(list) ? list : [];
        lastListAt = Date.now();
      }
      const found = spacesCache.find(s => s && s.name === desiredSpace);
      if (!found || found.state === 'closed') {
        if (Date.now() - lastFrameSentAt > 1000) {
          const ctrl = await post({ type: 'status', status: 'idle', spaceName: desiredSpace, tabs: [], message: 'space-not-created' });
          lastOkAt = Date.now();
          lastFrameSentAt = Date.now();
          if (ctrl && ctrl.stop) stop = true;
          if (ctrl && typeof ctrl.switchPageLabel === 'string') desiredLabel = ctrl.switchPageLabel;
          if (ctrl && typeof ctrl.switchSpaceName === 'string') desiredSpace = ctrl.switchSpaceName;
        }
        await sleep(INTERVAL);
        continue;
      }
      if (found.ownership === 'agentDelegatedToUser') {
        if (Date.now() - lastFrameSentAt > 1000) {
          const ctrl = await post({ type: 'status', status: 'user-control', spaceName: desiredSpace, tabs: [], message: 'user-control' });
          lastOkAt = Date.now();
          lastFrameSentAt = Date.now();
          if (ctrl && ctrl.stop) stop = true;
          if (ctrl && typeof ctrl.switchPageLabel === 'string') desiredLabel = ctrl.switchPageLabel;
          if (ctrl && typeof ctrl.switchSpaceName === 'string') desiredSpace = ctrl.switchSpaceName;
        }
        await sleep(INTERVAL);
        continue;
      }
      const task = await withTimeout(useTaskSpace(desiredSpace), 10000, 'useTaskSpace');
      if (!task || task.error) throw new Error(String((task && (task.error_code || task.error)) || 'useTaskSpace failed'));
      const tabs = await withTimeout(__gaiaTabs(task), 8000, 'task.tabs');
      lastListAt = 0;
      const label = __gaiaTargetLabel(tabs, desiredLabel);
      // Resolve page.handle fresh each tick: task tabs can be replaced behind an unchanged label.
      const pageHandle = task.page(label);
      const tabInfo = tabs.find(t => t.label === label);
      const currentUrl = String((tabInfo && tabInfo.url) || '');
      if (currentUrl !== lastUrl) { lastData = ''; lastUrl = currentUrl; }
      const params = await __gaiaCaptureParams(pageHandle, { format: 'jpeg', quality: QUALITY }, SCALE);
      const shot = await pageHandle.cdp('Page.captureScreenshot', params, { timeout: 3000 });
      const now = Date.now();
      let ctrl;
      if (shot && typeof shot.data === 'string' && (shot.data !== lastData || now - lastFrameSentAt > 1500)) {
        lastData = shot.data;
        lastFrameSentAt = now;
        ctrl = await post({ type: 'frame', spaceName: desiredSpace, pageLabel: label, tabs, data: shot.data, at: now });
      } else {
        ctrl = await post({ type: 'heartbeat', spaceName: desiredSpace, pageLabel: label, tabs, at: now });
      }
      lastOkAt = Date.now();
      if (ctrl && ctrl.stop) { stop = true; reason = 'host-stop'; }
      if (ctrl && typeof ctrl.switchPageLabel === 'string') {
        if (ctrl.switchPageLabel !== desiredLabel) lastData = '';
        desiredLabel = ctrl.switchPageLabel;
      }
      if (ctrl && typeof ctrl.switchSpaceName === 'string') desiredSpace = ctrl.switchSpaceName;
      if (!stop) await sleep(INTERVAL);
    } catch (err) {
      lastListAt = 0;
      const message = String(err && (err.message || err) || 'preview error');
      try {
        const ctrl = await post({ type: 'status', status: 'degraded', tabs: [], message: message.slice(0, 200) });
        lastOkAt = Date.now();
        if (ctrl && ctrl.stop) { stop = true; reason = 'host-stop'; }
      } catch {
        if (Date.now() - lastOkAt < 30000) await sleep(1000);
      }
      // Keep a broken ego session from pinning a half-dead worker forever: exit for host respawn.
      if (!stop) process.exit(1);
    }
  }
  return { reason, loops };
}

let summary;
try { summary = await main(); } catch (err) { summary = { reason: 'fatal', error: String(err && (err.message || err) || err) }; }
process.stdout.write('\\n' + ${JSON.stringify(WORKER_EXIT_MARKER)} + JSON.stringify(summary) + '\\n');
`
}
