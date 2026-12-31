/** Small shared helpers: Go-compatible JSON serialization, hashing, error formatting. */
import { createHash } from 'node:crypto'

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Escape a string the way Go's encoding/json does. */
function goEscapeString(value, escapeHtml) {
  let out = '"'
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    const code = value.charCodeAt(i)
    if (ch === '"') { out += '\\"'; continue }
    if (ch === '\\') { out += '\\\\'; continue }
    if (ch === '\n') { out += '\\n'; continue }
    if (ch === '\r') { out += '\\r'; continue }
    if (ch === '\t') { out += '\\t'; continue }
    if (code < 0x20) { out += `\\u${code.toString(16).padStart(4, '0')}`; continue }
    if (code === 0x2028 || code === 0x2029) { out += `\\u${code.toString(16)}`; continue }
    if (escapeHtml && (ch === '<' || ch === '>' || ch === '&')) {
      out += `\\u${code.toString(16).padStart(4, '0')}`
      continue
    }
    out += ch
  }
  return out + '"'
}

function goJsonValue(value, indent, depth, escapeHtml) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return goEscapeString(value, escapeHtml)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non-finite number cannot be serialized')
    return JSON.stringify(value)
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    const items = value.map(item => goJsonValue(item, indent, depth + 1, escapeHtml))
    if (indent <= 0) return `[${items.join(',')}]`
    if (items.length === 0) return '[]'
    const pad = ' '.repeat(indent * (depth + 1))
    const closePad = ' '.repeat(indent * depth)
    return `[\n${items.map(item => pad + item).join(',\n')}\n${closePad}]`
  }
  const keys = Object.keys(value).filter(key => value[key] !== undefined)
  const kvSep = indent <= 0 ? ':' : ': '
  const entries = keys.map(key =>
    `${goEscapeString(key, escapeHtml)}${kvSep}${goJsonValue(value[key], indent, depth + 1, escapeHtml)}`)
  if (indent <= 0) return `{${entries.join(',')}}`
  if (entries.length === 0) return '{}'
  const pad = ' '.repeat(indent * (depth + 1))
  const closePad = ' '.repeat(indent * depth)
  return `{\n${entries.map(entry => pad + entry).join(',\n')}\n${closePad}}`
}

/** Compact JSON identical to Go json.Marshal (HTML escaping on). */
export function goCompactJson(value) {
  return goJsonValue(value, 0, 0, true)
}

/** Indented JSON identical to Go json.Encoder with SetEscapeHTML(false) and 2-space indent. */
export function goPrettyJson(value) {
  return goJsonValue(value, 2, 0, false)
}

export function sortObjectKeys(map) {
  const out = {}
  for (const key of Object.keys(map).sort()) out[key] = map[key]
  return out
}

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function runeLength(text) {
  return [...text].length
}
