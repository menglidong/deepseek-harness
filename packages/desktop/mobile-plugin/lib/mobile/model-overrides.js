// 合并 patch 时只动 contextWindow/maxTokens，store 里别的覆盖字段必须原样回写。
'use strict';

/**
 * 模型参数覆盖（移动端「模型管理」）：读写**单个模型**的 `contextWindow` / `maxTokens`，
 * 外加一份按压缩预算公式算出来的阈值预览。
 *
 * 两条路由：`GET /api/mobile/v1/model-overrides`（只读，含 revision 与逐模型 facts/budget）、
 * `POST /api/mobile/v1/model-overrides/apply`（写，带 expectedRevision 乐观锁）。
 *
 * 与 `/model-meta` 的分工要说清，否则看着像同一件事做了两遍：那条写的是**渠道里烘死的模型
 * 定义**（`llm-pi-ai.providers.<id>.models[]`，只到自建渠道、内置一律 409）；这一条走宿主的
 * override store（`LlmRuntime.readModelOverrides` / `writeModelOverrides`），白名单由宿主给
 * （`listConfigurableProviders`），所以内置渠道也能改，且**不切换当前会话用的模型**。
 *
 * 三条不能松的边界：
 *  1. **只碰这两个键**：store 里可能已有 `name` / `inputModalities` 覆盖（宿主字段白名单比
 *     我们宽），合并时整张表深拷贝后只改这两个键，其它模型与其它字段一个字节都不动；
 *  2. **ns 必须落在宿主白名单里**：手机不许写任意 settings 命名空间；
 *  3. **读不到就降级而不是报错**：宿主太老 / store 未注册一律 200 `supported:false`，App 据此
 *     把这一屏切成只读，而不是弹一个用户处置不了的错误。写那条没法降级，才如实回 409/400。
 */

const { sendJson, readJsonBody } = require('../shared/http-util');
const { invoke } = require('./host-bridge/transport.js');
const { dropSessionModelsForDevice } = require('./session-cache.js');
const modelMeta = require('./model-meta.js');

/** 宿主 `validateModelOverrides` 的字段白名单比这两条宽；路由这一侧只放这两个键过去。 */
const PATCH_FIELDS = ['contextWindow', 'maxTokens'];
/** 与 `model-caps.js` 同一档：再大就不是 token 数了。 */
const MAX_TOKENS = 10_000_000;
const MAX_MODEL_CHARS = 512;
/** `?models=a,b,…` 最多额外问 32 条、整段最多 8KB：这是给预览用的，不是给批量导出用的。 */
const MAX_EXTRA_MODELS = 32;
const MAX_MODELS_QUERY_CHARS = 8192;
/** 活配置读不到时的兜底，与 `compaction-basic` 的默认档位同值。 */
const DEFAULT_THRESHOLD_RATIO = 0.8;
const DEFAULT_HEADROOM_TOKENS = 65536;
const DEFAULT_COMPLETION_RESERVE_CAP_TOKENS = 65536;

let cachedDefaultReserveCap;
/** 探测宿主 `compaction-basic` 是否支持 `completionReserveCapTokens`：看包根导出引擎的 Config.dict 键名。 */
async function defaultCompletionReserveCap() {
  if (cachedDefaultReserveCap !== undefined) return cachedDefaultReserveCap;
  try {
    const mod = await import('@deepseek-ai/dsh-compaction-basic');
    const schema = mod && mod.BasicCompactionEngine && mod.BasicCompactionEngine.Config;
    const dict = schema && typeof schema === 'function' ? schema.dict : null;
    cachedDefaultReserveCap = dict && Object.hasOwn(dict, 'completionReserveCapTokens')
      ? DEFAULT_COMPLETION_RESERVE_CAP_TOKENS
      : null;
  } catch {
    cachedDefaultReserveCap = null;
  }
  return cachedDefaultReserveCap;
}

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 只认真正数出来的正整数：覆盖值要原样进宿主的 zod 校验，这里不做字符串到数字的猜测。 */
function positiveInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

/** 宿主可能抛 LlmError（`{code,message,details}`），也可能抛字符串；统一成可判定的形状。 */
function errorObject(error) {
  if (!error) return { code: '', message: '' };
  if (typeof error === 'string') return { code: '', message: error };
  return {
    code: typeof error.code === 'string' ? error.code : '',
    message: typeof error.message === 'string' ? error.message : String(error),
    ...(plainObject(error.details) ? { details: error.details } : {}),
  };
}

/**
 * 同一个语义在两条路上名字不一样：进程内是 `MODEL_OVERRIDES_CONFLICT`，网关那侧可能被收敛成
 * `llm/model-overrides-conflict`。去掉命名空间前缀、下划线换成连字符再比，两边一次判完。
 */
function normalizeCode(code) {
  const raw = String(code || '').trim();
  const tail = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  return tail.toLowerCase().replace(/_/g, '-');
}

const CODE_KINDS = new Map([
  ['model-overrides-conflict', 'conflict'],
  ['invalid-model-overrides', 'invalid'],
  ['model-overrides-rejected', 'invalid'],
  ['model-overrides-invalid', 'invalid'],
  ['no-model-overrides', 'unsupported'],
  ['model-overrides-unsupported', 'unsupported'],
  ['host-unavailable', 'unavailable'],
  ['host-unsupported', 'unavailable'],
  ['missing-capability', 'unavailable'],
  ['missingcapability', 'unavailable'],
  ['invocation-unavailable', 'unavailable'],
  ['service-unavailable', 'unavailable'],
  ['method-unavailable', 'unavailable'],
]);

function classify(code) {
  return CODE_KINDS.get(normalizeCode(code)) || 'other';
}

// ---------------------------------------------------------------------------
// 宿主侧的三只手：白名单、读、写。进程内优先（同进程，直接拿 LlmRuntime），
// 缺方法才回退网关；`ctx.get` 本身在旧宿主上会抛，所以每一步都包 try。
// ---------------------------------------------------------------------------

function llmOf(ctx) {
  try {
    const llm = typeof ctx.get === 'function' ? ctx.get('llm') : null;
    return plainObject(llm) ? llm : null;
  } catch {
    return null;
  }
}

/**
 * 宿主给的「哪些渠道能改覆盖」白名单。
 *
 * 回 `null` ＝ 拿不到这份清单（没有 llm 服务，或它太老没这个方法）；回 `[]` ＝ 清单确实是空的。
 * 这两件事对手机的区别只在诊断措辞上，对能不能写没区别（前者降级只读，后者 403）。
 */
function entriesOf(llm) {
  if (!llm || typeof llm.listConfigurableProviders !== 'function') return null;
  let raw;
  try {
    raw = llm.listConfigurableProviders();
  } catch {
    return null;
  }
  if (!Array.isArray(raw)) return null;
  return raw
    .filter((entry) => plainObject(entry) && typeof entry.settingsNs === 'string' && entry.settingsNs !== '')
    .map((entry) => ({
      provider: typeof entry.provider === 'string' ? entry.provider : '',
      settingsNs: entry.settingsNs,
      displayName: typeof entry.displayName === 'string' ? entry.displayName : '',
    }));
}

/** provider 优先（一个 provider 多条时取第一条），否则按 ns 反查 provider。不在名单里回 null。 */
function resolveTarget(entries, provider, ns) {
  if (!Array.isArray(entries)) return null;
  if (provider !== '') {
    const hit = entries.find((entry) => entry.provider === provider);
    return hit ? { provider: hit.provider, ns: hit.settingsNs } : null;
  }
  const hits = entries.filter((entry) => entry.settingsNs === ns);
  return hits.length === 0 ? null : { provider: hits[0].provider, ns };
}

/** store 回的形状只做“能不能用”的兜底，不改写数值：revision 非负整数、overrides 是个表。 */
function normalizeSnapshot(value) {
  const snapshot = plainObject(value) ? value : {};
  const revision = Number.isInteger(snapshot.revision) && snapshot.revision >= 0 ? snapshot.revision : 0;
  return { revision, overrides: plainObject(snapshot.overrides) ? snapshot.overrides : {} };
}

async function readSnapshot(ctx, llm, settingsNs) {
  if (llm && typeof llm.readModelOverrides === 'function') {
    try {
      return { snapshot: normalizeSnapshot(llm.readModelOverrides(settingsNs)) };
    } catch (error) {
      return { error: errorObject(error) };
    }
  }
  const result = await invoke(ctx, 'llm', 'getModelOverrides', { settingsNs });
  if (result.error) return { error: errorObject(result.error) };
  return { snapshot: normalizeSnapshot(result.value) };
}

/** `writeModelOverrides` 是 async（同步落 store、返回 Promise），必须 await 才算写完。 */
async function writeSnapshot(ctx, llm, settingsNs, overrides, expectedRevision) {
  if (llm && typeof llm.writeModelOverrides === 'function') {
    try {
      return { snapshot: normalizeSnapshot(await llm.writeModelOverrides(settingsNs, overrides, expectedRevision)) };
    } catch (error) {
      return { error: errorObject(error) };
    }
  }
  const result = await invoke(ctx, 'llm', 'mutateModelOverrides', { settingsNs, overrides, expectedRevision });
  if (result.error) return { error: errorObject(result.error) };
  return { snapshot: normalizeSnapshot(result.value) };
}

// ---------------------------------------------------------------------------
// 压缩预算预览（纯函数，App 端不重算，全在这里给）
// ---------------------------------------------------------------------------

function engineConfigOf(engine) {
  return plainObject(engine) && plainObject(engine.config) ? engine.config : null;
}

/** 拿不到活引擎实例时（preset `isolate` 组把 `compaction` 收在子组作用域）：按宿主默认档位 + 能力探测的 cap 兜底。 */
async function compactionFallbackConfig() {
  return {
    thresholdRatio: DEFAULT_THRESHOLD_RATIO,
    headroomTokens: DEFAULT_HEADROOM_TOKENS,
    completionReserveCapTokens: await defaultCompletionReserveCap(),
  };
}

/**
 * 活配置（`ResolvedConfig`）。`dsh-web-app` 把根级 `compaction-basic` 关了，压缩后端按 preset
 * `isolate: { compaction: true }` 挂在每个会话的 agent 作用域里，所以：
 *   1. 先试根 `ctx.get('compaction')`（非 preset 布局的宿主）；
 *   2. 否则按 `sessionId` 用 `sessionController.resolveAgent` 拿 `agent.ctx.get('compaction').config`；
 *   3. 都拿不到回 null（按老宿主兜底，不虚构 cap）。
 */
async function compactionConfigOf(ctx, sessionId = '') {
  try {
    const rootCfg = engineConfigOf(typeof ctx.get === 'function' ? ctx.get('compaction') : null);
    if (rootCfg) return rootCfg;
  } catch { /* 继续试会话作用域 */ }
  if (typeof sessionId !== 'string' || sessionId === '' || sessionId.length > 128) return null;
  try {
    const controller = typeof ctx.get === 'function' ? ctx.get('sessionController') : null;
    if (!controller || typeof controller.resolveAgent !== 'function') return null;
    const resolved = await controller.resolveAgent(sessionId);
    const agent = resolved && (resolved.agent || resolved);
    if (!agent) return null;
    const agentCtx = agent.ctx;
    if (!agentCtx) return null;
    const scoped = typeof agentCtx.get === 'function' ? agentCtx.get('compaction') : agentCtx.compaction;
    return engineConfigOf(scoped);
  } catch {
    return null;
  }
}

function pickNumber(candidates, fallback) {
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return fallback;
}

/**
 * 这一条模型的压缩档位，取值顺序与 `compaction-basic` 的 `resolveCompactSpec` 一致：
 * per-model policy → 全局 config → 内置默认。
 *
 * `completionReserveCapTokens` 是更新宿主才有的字段，老宿主读出来是 `undefined` ⇒ `null`
 * （不封顶），不能让 `undefined` 漏进 JSON（那一格在 App 上要显示成「不封顶」）。
 */
function policyOf(config, provider, model) {
  const source = plainObject(config) ? config : {};
  const policies = Array.isArray(source.modelPolicies) ? source.modelPolicies : [];
  const hit = policies.find((entry) => plainObject(entry) && entry.provider === provider && entry.model === model) || null;
  return {
    thresholdRatio: pickNumber([hit && hit.thresholdRatio, source.thresholdRatio], DEFAULT_THRESHOLD_RATIO),
    headroomTokens: pickNumber([hit && hit.headroomTokens, source.headroomTokens], DEFAULT_HEADROOM_TOKENS),
    completionReserveCapTokens: typeof source.completionReserveCapTokens === 'number' && source.completionReserveCapTokens > 0
      ? source.completionReserveCapTokens
      : null,
    auto: source.auto !== false,
  };
}

/**
 * 预算公式（预留走「adapter default」那一档 —— 模型覆盖本身就是默认路径上的值）：
 *
 *   reserve          = cap ?? effMaxTokens 里取小的
 *   messageBudget    = W - reserve
 *   pressureBudget   = messageBudget - headroomTokens
 *   thresholdTokens  = floor(min(W * thresholdRatio, pressureBudget))
 *
 * 三个预算量只要有一个非正就是「这套参数压不动」：回 `valid:false` 且阈值给 `null`，
 * 让界面上写「无法给出压缩阈值」而不是显示一个假的数字。`thresholdRatio` 这一格回的是
 * **算完之后的实际占比**（不是档位里那个 0.8），App 直接拿它画进度条。
 */
function buildBudget(contextWindow, maxTokens, policy) {
  const window = positiveInt(contextWindow) || 0;
  const effMaxTokens = positiveInt(maxTokens) || 0;
  const ratio = policy && typeof policy.thresholdRatio === 'number' ? policy.thresholdRatio : DEFAULT_THRESHOLD_RATIO;
  const headroom = policy && typeof policy.headroomTokens === 'number' ? policy.headroomTokens : DEFAULT_HEADROOM_TOKENS;
  const cap = policy && typeof policy.completionReserveCapTokens === 'number' && policy.completionReserveCapTokens > 0
    ? policy.completionReserveCapTokens
    : null;
  const reserved = cap === null ? effMaxTokens : Math.min(effMaxTokens, cap);
  const messageBudget = window - reserved;
  const pressureBudget = messageBudget - headroom;
  if (window <= 0 || messageBudget <= 0 || pressureBudget <= 0) {
    return {
      contextWindow: window,
      maxTokens: effMaxTokens,
      reservedCompletionTokens: reserved,
      thresholdTokens: null,
      thresholdRatio: null,
      valid: false,
    };
  }
  const thresholdTokens = Math.floor(Math.min(window * ratio, pressureBudget));
  return {
    contextWindow: window,
    maxTokens: effMaxTokens,
    reservedCompletionTokens: reserved,
    thresholdTokens,
    thresholdRatio: thresholdTokens / window,
    valid: true,
  };
}

// ---------------------------------------------------------------------------
// 合并与入参校验
// ---------------------------------------------------------------------------

/**
 * 深拷贝整张覆盖表。store 里存的就是 JSON，往返一次最稳（顺带把 `undefined` 摘干净）；
 * 万一宿主给的不是纯 JSON，退回浅拷贝也别把整个请求弄挂。
 */
function cloneOverrides(overrides) {
  try {
    const cloned = JSON.parse(JSON.stringify(overrides));
    return plainObject(cloned) ? cloned : {};
  } catch {
    return { ...overrides };
  }
}

/**
 * 把 patch 合进这一条模型：`null` 删键、数字设值；两个键都清空且没有别的覆盖字段时，
 * 整条模型从表里摘掉（＝ App 上的「恢复默认」）。
 */
function mergeModelOverridePatch(overrides, model, patch) {
  const next = cloneOverrides(plainObject(overrides) ? overrides : {});
  const entry = plainObject(next[model]) ? next[model] : {};
  for (const key of PATCH_FIELDS) {
    if (!Object.hasOwn(patch, key)) continue;
    if (patch[key] === null) delete entry[key];
    else entry[key] = patch[key];
  }
  if (Object.keys(entry).length === 0) delete next[model];
  else next[model] = entry;
  return next;
}

/** 写请求的入参：ns/provider 只在这里 trim，白名单判定留给 resolveTarget（与 GET 同一条路）。 */
function normalizeWrite(body) {
  const source = plainObject(body) ? body : null;
  if (!source) return { error: { code: 'bad-request', message: '需要 { model, patch, expectedRevision }' } };
  const provider = typeof source.provider === 'string' ? source.provider.trim() : '';
  const ns = typeof source.ns === 'string' ? source.ns.trim() : '';
  if (provider === '' && ns === '') return { error: { code: 'bad-request', message: '需要 provider 或 ns' } };
  const model = typeof source.model === 'string' ? source.model.trim() : '';
  if (model === '' || model.length > MAX_MODEL_CHARS) {
    return { error: { code: 'bad-request', message: `模型 id 必须是 1–${MAX_MODEL_CHARS} 个字符` } };
  }
  const rawPatch = source.patch;
  if (!plainObject(rawPatch)) {
    return { error: { code: 'bad-request', message: `patch 只能是 { ${PATCH_FIELDS.join(' / ')} } 里的字段` } };
  }
  const patch = {};
  for (const key of Object.keys(rawPatch)) {
    if (!PATCH_FIELDS.includes(key)) {
      return { error: { code: 'bad-request', message: `这条接口只能改 ${PATCH_FIELDS.join(' / ')}，不认识 ${key}` } };
    }
    const value = rawPatch[key];
    if (value === undefined) continue;
    // 0 与 null 同视为清除：Android 侧 org.json/UTSJSONObject 对 null 值容易当删键处理，App 统一发 0。
    if (value === null || value === 0) {
      patch[key] = null;
      continue;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_TOKENS) {
      return { error: { code: 'bad-request', message: `${key} 必须是 1–${MAX_TOKENS} 的正整数，或给 0 / null 清除覆盖` } };
    }
    patch[key] = value;
  }
  if (Object.keys(patch).length === 0) return { error: { code: 'bad-request', message: '没有要改的字段' } };
  const expectedRevision = source.expectedRevision;
  if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) || expectedRevision <= 0) {
    return { error: { code: 'bad-request', message: 'expectedRevision 必须是正整数（拿读到的 revision 原样带上来）' } };
  }
  const sessionId = typeof source.sessionId === 'string' && source.sessionId.length <= 128 ? source.sessionId.trim() : '';
  return { provider, ns, model, patch, expectedRevision, sessionId };
}

/** 要算 facts 的模型集合：已覆盖的那些一定算，再按 `?models=` 补问（去重、限条数）。 */
function requestedModels(overrides, raw) {
  const ids = Object.keys(plainObject(overrides) ? overrides : {});
  const text = typeof raw === 'string' ? raw : '';
  if (text.length > MAX_MODELS_QUERY_CHARS) return ids;
  let extras = 0;
  for (const item of text.split(',')) {
    const id = item.trim().slice(0, MAX_MODEL_CHARS);
    if (id === '' || ids.includes(id)) continue;
    if (extras >= MAX_EXTRA_MODELS) break;
    extras += 1;
    ids.push(id);
  }
  return ids;
}

/**
 * 逐模型的有效值与预算。
 *
 * 一条 `resolveModelInfo` 失败只跳过那一格（别的模型还得能看），整请求不挂。宿主没有
 * `resolveModelInfo`、或这条渠道反查不到 provider id 时什么都不算：`facts`/`budget` 给空表，
 * 覆盖表与 revision 照回 —— App 还能显示「已经改过什么」，只是预览算不出来。
 */
async function collectFacts(llm, provider, ids, overrides, config) {
  const facts = {};
  const budget = {};
  if (provider === '' || !llm || typeof llm.resolveModelInfo !== 'function') return { facts, budget };
  for (const id of ids) {
    let info;
    try {
      info = await llm.resolveModelInfo(provider, id);
    } catch {
      continue;
    }
    if (!plainObject(info)) continue;
    const contextWindow = positiveInt(info.context && info.context.contextWindow);
    const defaultMaxTokens = positiveInt(info.defaultMaxTokens);
    const entry = plainObject(overrides[id]) ? overrides[id] : {};
    const meta = modelMeta.lookupModelMeta(id);
    const base = positiveInt(meta && meta.contextWindow);
    const policy = policyOf(config, provider, id);
    facts[id] = {
      contextWindow,
      defaultMaxTokens,
      ...(base === null ? {} : { baseContextWindow: base }),
      contextWindowOverridden: entry.contextWindow !== undefined,
      maxTokensOverridden: entry.maxTokens !== undefined,
      policy,
    };
    budget[id] = buildBudget(contextWindow, defaultMaxTokens, policy);
  }
  return { facts, budget };
}

function unsupportedRead(provider, ns, reason) {
  return {
    ok: true, supported: false, reason, provider, ns,
    revision: 0, overrides: {}, facts: {}, budget: {},
  };
}

const FORBIDDEN = { code: 'model-overrides-ns-forbidden', message: '该渠道不支持或不允许修改模型覆盖' };

/** 写那条的错误映射：冲突与「不支持」是 409（可重试/要换渠道），值被拒是 400。 */
function sendWriteError(res, error) {
  const kind = classify(error && error.code);
  const details = plainObject(error && error.details) ? { details: error.details } : {};
  if (kind === 'conflict') {
    return sendJson(res, 409, {
      ok: false,
      error: { code: 'model-overrides-conflict', message: '模型参数已在别处修改，请刷新后重试', ...details },
    });
  }
  if (kind === 'invalid') {
    return sendJson(res, 400, {
      ok: false,
      error: { code: 'model-overrides-invalid', message: (error && error.message) || '宿主拒绝了这份覆盖值' },
    });
  }
  if (kind === 'unsupported') {
    return sendJson(res, 409, { ok: false, error: { code: 'model-overrides-unsupported', message: '该模型所属渠道不支持参数覆盖' } });
  }
  return sendJson(res, 400, {
    ok: false,
    error: {
      code: (error && error.code) || 'model-overrides-write-failed',
      message: (error && error.message) || '写入模型参数失败',
      ...details,
    },
  });
}

/**
 * GET /api/mobile/v1/model-overrides?ns=…&provider=…&models=a,b
 *
 * `provider` 与 `ns` 至少给一个；只回这份白名单里的渠道。读不出覆盖能力时回 200
 * `supported:false`（宿主太老 / store 未注册），让 App 安静降级成只读。
 */
async function handleModelOverrides(ctx, req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: '这条要 GET' } });
  }
  const url = new URL(req.url, 'http://mobile.local');
  const provider = (url.searchParams.get('provider') || '').trim();
  const ns = (url.searchParams.get('ns') || '').trim();
  if (provider === '' && ns === '') {
    return sendJson(res, 400, { ok: false, error: { code: 'bad-request', message: '需要 provider 或 ns' } });
  }
  const llm = llmOf(ctx);
  const entries = entriesOf(llm);
  if (entries === null) {
    // 没有 llm 服务 / 它没这个方法：与「store 未注册」同等对待，App 走只读。
    return sendJson(res, 200, unsupportedRead(provider, ns, llm ? 'model-overrides-unsupported' : 'host-unavailable'));
  }
  const target = resolveTarget(entries, provider, ns);
  if (!target) return sendJson(res, 403, { ok: false, error: FORBIDDEN });

  const read = await readSnapshot(ctx, llm, target.ns);
  if (read.error) {
    const kind = classify(read.error.code);
    if (kind === 'unsupported') return sendJson(res, 200, unsupportedRead(target.provider, target.ns, 'model-overrides-unsupported'));
    if (kind === 'unavailable') return sendJson(res, 200, unsupportedRead(target.provider, target.ns, read.error.code || 'host-unavailable'));
    return sendJson(res, 400, { ok: false, error: read.error });
  }

  const sessionId = (url.searchParams.get('sessionId') || '').trim();
  const config = (await compactionConfigOf(ctx, sessionId)) || (await compactionFallbackConfig());
  const ids = requestedModels(read.snapshot.overrides, url.searchParams.get('models'));
  const { facts, budget } = await collectFacts(llm, target.provider, ids, read.snapshot.overrides, config);
  sendJson(res, 200, {
    ok: true,
    supported: true,
    provider: target.provider,
    ns: target.ns,
    revision: read.snapshot.revision,
    overrides: read.snapshot.overrides,
    facts,
    budget,
  });
}

/**
 * POST /api/mobile/v1/model-overrides/apply
 * `{ ns?, provider?, model, patch: { contextWindow?: number|null, maxTokens?: number|null }, expectedRevision }`
 *
 * 写完**再读一遍**回真值：`resolveModelInfo` 里已经是覆盖生效后的有效窗口/输出上限，App 不必
 * 自己合并、也不会因为本地那份旧 revision 显示成两个数。并发冲突交给 store 判（它是权威），
 * 这里只把 `MODEL_OVERRIDES_CONFLICT` 翻成 409 让 App 提示「刷新重试」。
 */
async function handleModelOverridesWrite(ctx, req, res) {
  const body = await readJsonBody(req, 64 * 1024);
  const normalized = normalizeWrite(body);
  if (normalized.error) return sendJson(res, 400, { ok: false, error: normalized.error });

  const llm = llmOf(ctx);
  const entries = entriesOf(llm);
  if (entries === null) {
    return sendJson(res, 400, {
      ok: false,
      error: {
        code: llm ? 'model-overrides-unsupported' : 'host-unavailable',
        message: llm
          ? '这台电脑的宿主不支持模型参数覆盖，请更新 DSH'
          : '这台电脑的模型服务还没就绪，请稍后再试',
      },
    });
  }
  const target = resolveTarget(entries, normalized.provider, normalized.ns);
  if (!target) return sendJson(res, 403, { ok: false, error: FORBIDDEN });

  const read = await readSnapshot(ctx, llm, target.ns);
  if (read.error) return sendWriteError(res, read.error);
  const next = mergeModelOverridePatch(read.snapshot.overrides, normalized.model, normalized.patch);
  const write = await writeSnapshot(ctx, llm, target.ns, next, normalized.expectedRevision);
  if (write.error) return sendWriteError(res, write.error);

  // 有效窗口/输出上限是宿主算的，所以写完重新问一遍，别把提交值当生效值回出去。
  const latest = await readSnapshot(ctx, llm, target.ns);
  const snapshot = latest.error ? write.snapshot : latest.snapshot;
  const { facts, budget } = await collectFacts(llm, target.provider, [normalized.model], snapshot.overrides, (await compactionConfigOf(ctx, normalized.sessionId)) || (await compactionFallbackConfig()));
  // 覆盖改变了 `/session/models` 投影出来的窗口与输出上限，那份是设备级缓存：整批作废。
  dropSessionModelsForDevice(ctx, req);
  sendJson(res, 200, {
    ok: true,
    supported: true,
    provider: target.provider,
    ns: target.ns,
    revision: snapshot.revision,
    overrides: snapshot.overrides,
    facts,
    budget,
  });
}

module.exports = {
  handleModelOverrides,
  handleModelOverridesWrite,
  buildBudget,
  mergeModelOverridePatch,
  normalizeWrite,
  policyOf,
  requestedModels,
  resolveTarget,
  normalizeSnapshot,
  normalizeCode,
  classify,
  cloneOverrides,
  entriesOf,
  collectFacts,
  PATCH_FIELDS,
  MAX_TOKENS,
  MAX_MODEL_CHARS,
  MAX_EXTRA_MODELS,
  DEFAULT_THRESHOLD_RATIO,
  DEFAULT_HEADROOM_TOKENS,
};
