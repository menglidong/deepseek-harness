// 2026-12-28：单会话永久删除，沿用归档清理的「进程内排队、宿主下次启动删盘」语义。
'use strict';

/**
 * 单会话永久删除：只删指定会话及其子代理记录。
 *
 * 与归档清理同一条安全边界：请求必须带 confirm: true；不删磁盘、不擦宿主归档集合，
 * 只把 id 排进 session-cleanup.cjs 的待删队列，由宿主下次启动时删，避免活着的宿主
 * 打开已删日志触发未捕获 ENOENT。运行中的会话拒绝删除，先停止再删。
 */

const { sendJson, readJsonBody } = require('../shared/http-util');
const { withIdempotency, requestIdOf } = require('./idempotency.js');
const { canonicalDeviceKey, deletedSessionIdsOf, rememberDeletedSessionIds, emitSessionRemoved } = require('./session-cache.js');
const { invalidateSessionList } = require('./sessions.js');
const { collectStats, DELETING_COLLECT_BUDGET_MS } = require('./stats-collect.cjs');
const { queueArchivedClearIds, sessionItemsOf, subagentDescendants } = require('../session-cleanup.cjs');
const { assertSessionCleanupSupported, assertSessionCleanupStillJsonl } = require('../shared/session-storage.cjs');
const { unwrap } = require('./envelope.js');

async function archiveSessionForDelete(ctx, sessionId) {
  const archive = ctx && ctx.apiProxy && ctx.apiProxy.workspace ? ctx.apiProxy.workspace.archiveSession : undefined;
  if (typeof archive !== 'function') return { code: 'host-unavailable', message: '宿主归档能力不可用' };
  try {
    const { error } = unwrap(await archive({
      rpcId: 'dsh-mobile-plugin-desktop-delete',
      method: 'workspace.archiveSession',
      payload: { sessionId },
    }));
    return error || null;
  } catch (error) {
    return { code: 'session-archive-failed', message: error && error.message ? error.message : String(error) };
  }
}

/**
 * 校验并排队删除一条主会话及其子代理记录。
 * @param {object} ctx 插件上下文。
 * @param {string} sessionId 已 trim 的会话 id。
 * @param {{ archive?: boolean }} options archive=true 时先让宿主归档，桌面侧栏默认列表立刻隐藏。
 * @returns {Promise<{status:number, body:object}>}
 */
async function queueSessionDelete(ctx, sessionId, options = {}) {
  const items = await sessionItemsOf(ctx, 'mobile');
  if (items === null) {
    return { status: 502, body: { ok: false, error: { code: 'session-list-unavailable', message: '暂时无法读取会话清单，请稍后重试' } } };
  }
  // 宿主进程里的会话清单可能还挂着刚排队的条目，已删集优先，重复请求按幂等成功返回。
  if (deletedSessionIdsOf(ctx).has(sessionId)) {
    return { status: 200, body: { ok: true, sessionIds: [] } };
  }
  const target = items.find((item) => item && item.sessionId === sessionId);
  if (!target) {
    return { status: 404, body: { ok: false, error: { code: 'session-not-found', message: '会话不存在或已被永久删除' } } };
  }
  const queued = [...new Set([sessionId, ...subagentDescendants(items, [sessionId])])];
  const runningId = queued.find((id) => items.some((item) => item && item.sessionId === id && item.running === true));
  if (runningId) {
    return { status: 409, body: { ok: false, error: { code: 'session-running', message: '会话正在运行，请先停止后再永久删除' } } };
  }
  const storageFailure = (error) => ({ status: 409, body: { ok: false, error: { code: error.code || 'session-cleanup-unsupported', message: error.message } } });
  try { await assertSessionCleanupSupported(ctx, queued); } catch (error) { return storageFailure(error); }
  // 删日志前最后补采一次用量，与归档清理同一条旁路。
  try {
    await collectStats(ctx, { sessionIds: [sessionId], force: true, budgetMs: DELETING_COLLECT_BUDGET_MS, skipPreview: true });
  } catch {
    /* 旁路 */
  }
  try { await assertSessionCleanupStillJsonl(ctx, [sessionId]); } catch (error) { return storageFailure(error); }
  if (options.archive === true) {
    const archiveError = await archiveSessionForDelete(ctx, sessionId);
    if (archiveError) {
      const active = archiveError.code === 'workspace/session-active';
      return {
        status: active ? 409 : 502,
        body: {
          ok: false,
          error: {
            code: active ? 'session-running' : (archiveError.code || 'session-archive-failed'),
            message: active ? '会话仍有进行中的工作，请先停止后再永久删除' : (archiveError.message || '会话归档失败'),
          },
        },
      };
    }
  }
  queueArchivedClearIds(queued);
  rememberDeletedSessionIds(ctx, queued);
  invalidateSessionList(ctx);
  return { status: 200, body: { ok: true, sessionIds: queued } };
}

/**
 * POST /api/mobile/v1/workspace/delete-session（token）
 * body: { sessionId, confirm: true }
 * → { ok: true, sessionIds: [...] }
 */
async function handleDeleteSession(ctx, req, res) {
  const body = await readJsonBody(req, 64 * 1024);
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!sessionId) {
    sendJson(res, 400, { ok: false, error: { code: 'session-id-required', message: '缺少 sessionId' } });
    return;
  }
  if (!body || body.confirm !== true) {
    sendJson(res, 400, { ok: false, error: { code: 'confirm-required', message: '永久删除会话不可恢复，请求需要带 confirm: true' } });
    return;
  }
  const outcome = await withIdempotency(ctx, canonicalDeviceKey(req), requestIdOf(req, body), async () => {
    return queueSessionDelete(ctx, sessionId);
  });
  if (outcome.status === 200) {
    const ids = outcome.body && Array.isArray(outcome.body.sessionIds) ? outcome.body.sessionIds : [];
    emitSessionRemoved(ctx, [...new Set([sessionId, ...ids])]);
  }
  sendJson(res, outcome.status, outcome.body);
}

/**
 * POST /api/relay/session-delete（桌面 UI，本机控制面）
 * body: { sessionId, confirm: true }
 * → { ok: true, sessionIds: [...] }
 *
 * 桌面右键菜单用：先归档让侧栏立即隐藏，再排队删盘，并通知已连接的桌面客户端该会话已移除。
 */
async function handleDesktopDeleteSession(ctx, req, res) {
  const body = await readJsonBody(req, 64 * 1024);
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!sessionId) {
    sendJson(res, 400, { ok: false, error: { code: 'session-id-required', message: '缺少 sessionId' } });
    return;
  }
  if (!body || body.confirm !== true) {
    sendJson(res, 400, { ok: false, error: { code: 'confirm-required', message: '永久删除会话不可恢复，请求需要带 confirm: true' } });
    return;
  }
  if (!ctx) {
    sendJson(res, 503, { ok: false, error: { code: 'host-unavailable', message: '宿主上下文不可用' } });
    return;
  }
  const outcome = await queueSessionDelete(ctx, sessionId, { archive: true });
  if (outcome.status === 200) {
    const ids = outcome.body && Array.isArray(outcome.body.sessionIds) ? outcome.body.sessionIds : [];
    // 幂等重放会回空 sessionIds；待删目标本身也要发 removed，否则旧快照里的行永远撤不掉。
    emitSessionRemoved(ctx, [...new Set([sessionId, ...ids])]);
  }
  sendJson(res, outcome.status, outcome.body);
}

module.exports = { handleDeleteSession, handleDesktopDeleteSession, queueSessionDelete };
