// 2026-12-31：增量轮询走真区间读——在线会话的日志是只追加的，(afterSeq, head) 一次读干净，
// 不再靠「拉最近 200 条事件再按 seq 筛」那扇窗口（长回合会越窗、空增量也不会真空）。
// 同一份文件管宿主事件日志的两条读法：区间读（afterSeq）与窗口对齐（beforeSeq 倒着翻页）。
'use strict';

/**
 * `GET /session/messages?afterSeq=…` 的真区间读（对标第二轮）。
 *
 * 老那条路是绕的：宿主 `sessions.history` 不认 afterSeq，插件只能 `maxMessages = max(limit,200)`
 * 拉最近一窗再筛。一次长工具回合就能把 200 格吃掉，缺口判成 `resyncRequired` —— 手机被迫整份
 * 重拉；而窗口里那些「比游标早」的压缩行 / 命令行还被无条件带进 items，于是空增量不空，
 * 手机每 15 秒都重铺一遍。在线会话的日志本身就是只追加数组（`event.seq === 数组下标`、
 * `session.seq === 日志长度`，见 dsh-build 的 `packages/core/session-data/src/data-array.ts`），
 * 所以直接问宿主拿 `(afterSeq, head]` 这一段：区间就是答案，不多一条也不少一条。
 *
 * 只在拿得到在线会话句柄时成立。句柄拿不到、宿主没有 `readEvents`、读法抛错、或区间本身
 * 读不圆（被裁剪过）——一律回 `false` 让调用方走历史窗口那条老路，行为与今天逐字一致。
 *
 * 依赖方向：本文件 → history-derive / attachments / local-images / presented-file-stats /
 * agy-translation / http-util，全是叶子；**不** require session-snapshot.js（那个文件引本文件，
 * 反向再引一次就成环，见 module-split.test.cjs 的查环）。
 */

const { sendJson } = require('../shared/http-util');
const { deriveMessages, INLINED_PROJECTION, toolResultPatchesFor } = require('./history-derive.js');
const { resolveEventAttachments } = require('./attachments.js');
const { createTextImageBudget, withTextImageSignature } = require('./local-images.js');
const { withPresentedFileStats } = require('./presented-file-stats.js');
const { validTranslation, carryTranslation } = require('./agy-translation.cjs');

// 单请求的原始事件预算：一次增量最多读这么多条。超了不在本请求里分批推进（手机那边的
// 增量短路与「整份换窗」两种行为要分清），直接判 resyncRequired 让它落回权威快照。
const RANGE_READ_BUDGET = 2000;
// 折叠配对用的回溯格数：工具结果常落在比消息更早的位置，只看区间内会认不出这一轮的调用。
// 与 session-snapshot.js 的 TOOL_LOOKBACK_EVENTS 同值，只作折叠上下文、绝不下发。
const RANGE_LOOKBACK_EVENTS = 120;

/** 裸事件或 `{event}` 壳里的 seq（与 session-snapshot.js 的 eventSeqOf 同一判据）。 */
function seqOf(entry) {
  if (!entry || typeof entry !== 'object') return undefined;
  return entry.event && entry.event.seq !== undefined ? entry.event.seq : entry.seq;
}

/**
 * 在线会话对象：`sessionController.resolveAgent(sessionId)` → `resolved.agent.session`
 * （宿主自己的 `typert.lookups.configure('session')` 取的就是这一层，见
 * `packages/api/session-controller/src/agent.ts`）。任何一环缺失或抛错都当拿不到。
 */
async function liveSessionOf(ctx, sessionId) {
  try {
    const controller = ctx && typeof ctx.get === 'function' ? ctx.get('sessionController') : null;
    if (!controller || typeof controller.resolveAgent !== 'function') return null;
    const resolved = await controller.resolveAgent(sessionId);
    if (!resolved || resolved.error) return null;
    const agent = resolved.agent || resolved;
    const session = agent && (agent.session || agent);
    return session && typeof session === 'object' ? session : null;
  } catch {
    return null;
  }
}

/**
 * 读一段事件。`readEvents(fromInclusive, toExclusive)` 是非过时的那扇门（半开区间，
 * 单位就是事件 seq），老宿主只有同参数的 `snapshotEvents`。返回值可能是数组也可能是
 * Promise，统一 await。形状不对就交回 null 让调用方回退。
 */
async function readRange(session, from, to, signal) {
  const method = typeof session.readEvents === 'function' ? 'readEvents'
    : (typeof session.snapshotEvents === 'function' ? 'snapshotEvents' : null);
  if (!method) return null;
  const raw = await (signal ? session[method](from, to, signal) : session[method](from, to));
  return Array.isArray(raw) ? raw : null;
}

/**
 * 一发带 afterSeq 的增量读。返回 true 表示已经写好响应（含「空增量」这一档），
 * 返回 false 表示这条路走不通，调用方按历史窗口那条老路继续。
 */
async function handleRangeMessages(ctx, res, { sessionId, afterSeq, signal }) {
  const session = await liveSessionOf(ctx, sessionId);
  if (!session) return false;
  const head = Number.isSafeInteger(session.seq) && session.seq >= 0 ? session.seq : null;
  if (head === null) return false;
  // 游标已经在水位上：一次新事件都没有。这一档必须回**真空增量**，手机才敢短路掉重铺。
  if (afterSeq >= head) {
    if (signal && signal.aborted) return true;
    sendJson(res, 200, { ok: true, items: [], hasMore: false, lastSeq: afterSeq, rangeRead: true });
    return true;
  }
  const from = Math.max(0, afterSeq + 1);
  const resync = () => {
    sendJson(res, 200, {
      ok: true, items: [], hasMore: false, lastSeq: afterSeq, rangeRead: true, resyncRequired: true,
    });
    return true;
  };
  if (head - from > RANGE_READ_BUDGET) return resync();
  const lookbackFrom = Math.max(0, from - RANGE_LOOKBACK_EVENTS);
  let raw = null;
  try {
    raw = await readRange(session, lookbackFrom, head, signal);
  } catch {
    return false;
  }
  if (signal && signal.aborted) return true;
  // `null` ＝ 这扇宿主根本没有区间读法：安静回退到历史窗口，别把「读法缺失」说成数据坏了。
  if (raw === null) return false;
  // 读不圆 = 这一段被裁过（例如只留了尾部若干条），补不上来就别装成补上了。
  if (raw.length !== head - lookbackFrom) return resync();
  const lookback = raw.slice(0, from - lookbackFrom);
  const events = raw.slice(from - lookbackFrom);

  // 折叠要看整段（区间 + 回溯），出行只按区间：与历史那条同一个理由 —— 压缩行与命令行是
  // 一串事件攒出来的一行，先砍事件再折就会漏成「没有摘要的压缩行」。
  const budget = createTextImageBudget();
  const resolvedEvents = await Promise.all(events.map((event) => resolveEventAttachments(ctx, sessionId, event,
    { budget, referencesOnly: true }).then((resolved) => carryTranslation(event, resolved))));
  if (signal && signal.aborted) return true;
  const messages = deriveMessages(resolvedEvents, sessionId, lookback, withTextImageSignature(INLINED_PROJECTION, budget));
  const enriched = await withPresentedFileStats(ctx, sessionId, messages);
  // 真区间模式下 items 严格是「游标之后」的行：压缩 / 命令行也一样。空增量就是空数组，
  // 手机据此短路；跨在游标上的那一格由 App 的 findMergeIndex 按 id 就地合并。
  const inRange = (item) => Boolean(item) && ((Number.isSafeInteger(item.seq) && item.seq > afterSeq)
    || (item.turnLifecycle && Number.isSafeInteger(item.turnLifecycle.seq) && item.turnLifecycle.seq > afterSeq));
  const seqs = events.map(seqOf).filter((seq) => Number.isSafeInteger(seq) && seq >= 0);
  // 译文更新会把**更早**那行的正文改写，而本模式只发游标之后的行 —— 那种改写没法用增量
  // 表达，交给手机换一次权威窗口（译文默认关，命中时多一整份窗口比悄悄少一行划算）。
  const translated = events.filter((event) => validTranslation(event) && Number.isSafeInteger(event.seq) && event.seq > afterSeq);
  const translatedStale = translated.some((event) => {
    const hit = enriched.find((item) => item && item.id === event.data.messageId);
    return !hit || !inRange(hit);
  });
  if (translatedStale) return resync();
  const items = enriched.filter(inRange);
  const toolResults = toolResultPatchesFor(events, items, { bodies: false });
  // 跨段那份（回溯里的调用配区间里的结果，或反之）：老字段不动，新字段是它的超集。
  const toolResultUpdates = toolResultPatchesFor(events.concat(lookback), items, { bodies: false });
  sendJson(res, 200, {
    ok: true,
    items,
    hasMore: false,
    lastSeq: seqs.length ? Math.max(...seqs) : afterSeq,
    ...(seqs.length ? { oldestSeq: Math.min(...seqs) } : {}),
    rangeRead: true,
    ...(toolResults.length ? { toolResults } : {}),
    ...(toolResultUpdates.length ? { toolResultUpdates } : {}),
  });
  return true;
}

/**
 * 这一条原始事件是不是一轮的开头。
 *
 * 判据照 `history-derive.js` 未导出的 `isEntryTurnOpener`（那条管**折好之后**的行：
 * `role==='user' || kind==='wake'`），这里翻到事件层：`user/message` 里用户自己发的那句、
 * 定时任务投递的那句（折出来就是 `kind:'wake'` 行），以及 `turn/start` 这条轮边界。
 * 压缩检查点虽然也是一条 `user/message`，但它折成 compaction 行、不是起点，故排除。
 */
function isTurnOpenerEvent(entry) {
  const event = entry && typeof entry === 'object' && entry.event ? entry.event : entry;
  if (!event || typeof event !== 'object') return false;
  if (event.type === 'turn/start') return true;
  if (event.type !== 'user/message' || !event.data || typeof event.data !== 'object') return false;
  const kind = event.data.source && event.data.source.kind;
  return kind === undefined || kind === null || kind === 'user' || kind === 'schedule';
}

/**
 * 倒着翻页的取数窗：从尾部 `limit` 条那一刀起，**往前**对齐到一轮的开头。
 *
 * 原来直接 `slice(-limit)`，那一刀常切在回合中间 —— 屏幕上就是「凭空冒出的 AI 发言」，
 * 用户自己那句被切到上一页。对齐之后窗口比 `limit` 条略长（多出来的是这一轮的开头），
 * `lookback` 仍只留窗口之前最多 120 条、只供折叠配对，不下发。往前扫的范围就限在这一批
 * 已经取回的事件里（宿主取数窗是 `limit + 120`，那条线在 `session-snapshot.js` 与既有测试里
 * 钉着；为对齐去加宽它等于改常规翻页的流量）。扫到头还没找到轮次开头（这一截全是过程
 * 事件）时**保持原来那一刀**，不把窗口一路撑到日志开头 —— 窗口只该为「补上一个开头」变大。
 *
 * `start` 是窗口在整批事件里的下标，>0 即窗口之前还有更原始的事件（`lookback` 非空的等价判据）。
 */
function alignEntryWindow(allEvents, limit) {
  if (!Array.isArray(allEvents) || allEvents.length <= limit) return { events: allEvents, lookback: null, start: 0 };
  const cut = allEvents.length - limit;
  let start = cut;
  const floor = Math.max(0, cut - RANGE_LOOKBACK_EVENTS);
  while (start > floor && !isTurnOpenerEvent(allEvents[start])) start -= 1;
  if (!isTurnOpenerEvent(allEvents[start])) start = cut;
  return {
    events: allEvents.slice(start),
    lookback: start > 0 ? allEvents.slice(Math.max(0, start - RANGE_LOOKBACK_EVENTS), start) : null,
    start,
  };
}

module.exports = {
  RANGE_READ_BUDGET,
  RANGE_LOOKBACK_EVENTS,
  isTurnOpenerEvent,
  alignEntryWindow,
  liveSessionOf,
  readRange,
  handleRangeMessages,
};
