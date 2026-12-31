// 工具结果的取消、失败与成功状态由历史和实时路径共用。
'use strict';

/** 已落定结果只按持久化错误码认取消；普通运行失败仍保留失败态。 */
function isShellLikeToolName(name) {
  if (typeof name !== 'string' || !name) return false;
  const n = name.toLowerCase();
  if (n === 'bash' || n === 'shell' || n === 'sh' || n === 'cmd' || n === 'powershell' || n === 'pwsh'
    || n === 'exec' || n === 'terminal' || n === 'terminal_send') return true;
  return n.includes('bash') || n.includes('shell') || n.includes('command') || n.includes('exec');
}

function textHasNonZeroExit(text) {
  if (typeof text !== 'string' || !text) return false;
  const lower = text.toLowerCase();
  let pos = 0;
  let checked = 0;
  while (checked < 8) {
    const k = lower.indexOf('exit code', pos);
    if (k < 0) return false;
    let i = k + 9;
    while (i < lower.length && (lower[i] === ' ' || lower[i] === ':')) i++;
    const digitStart = i;
    while (i < lower.length && lower[i] >= '0' && lower[i] <= '9') i++;
    if (i > digitStart && parseInt(lower.slice(digitStart, i), 10) !== 0) return true;
    pos = i > pos ? i : pos + 9;
    checked++;
  }
  return false;
}

/**
 * 有些宿主把 shell 的非终止错误也标成 isError:false / 无 code（例如 PowerShell 找不到命令
 * 返回 0 退出码 + stderr CommandNotFoundException）：不能因此把失败工具显示成绿色成功。
 * 专用错误标记（CommandNotFoundException / CategoryInfo / 无法将…识别为）不依赖工具名；
 * 通用 exit code 文本只在 shell 类工具上采信，避免把 read/grep 读到的日志正文误判成失败。
 */
function shellOutputLooksFailed(name, output) {
  if (typeof output !== 'string' || !output) return false;
  const t = output.length > 12000 ? output.slice(0, 8000) + output.slice(-4000) : output;
  if (t.includes('CommandNotFoundException') || t.includes('FullyQualifiedErrorId') || t.includes('CategoryInfo')) return true;
  if (t.includes('is not recognized as')) return true;
  if (t.includes('无法将') && t.includes('识别为')) return true;
  return isShellLikeToolName(name) && textHasNonZeroExit(t);
}

function failTextOf(result) {
  if (result && typeof result.failText === 'string' && result.failText) return result.failText;
  return result && typeof result.output === 'string' ? result.output : '';
}

function toolResultState(result) {
  if (!result) return 'running';
  const code = result.code;
  if (code === 'interrupted' || code === 'ABORTED' || code === 'ABORTED_BEFORE_DISPATCH') return 'stopped';
  if (result.isError || code !== undefined) return 'error';
  return shellOutputLooksFailed(result.name, failTextOf(result)) ? 'error' : 'ok';
}

module.exports = { toolResultState };
