// Scribe uses integer JSON tokens and canonical strings for 128-bit words.
// Decode only string literals with JSON.parse. Never round a number via Number.
export const LIMIT = 16 * 1024 * 1024

export function parseExact(bytes: ArrayBuffer): unknown {
  if (bytes.byteLength > LIMIT) throw Error('File exceeds 16 MiB.')
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  let i = 0
  let nodes = 0
  function invalid(): never { throw Error('Invalid Scribe JSON at character ' + i + '.') }
  function space() {
    while (i < source.length && /[ \n\r\t]/.test(source[i]!)) i++
  }
  function string(): string {
    const start = i
    if (source[i++] !== '"') invalid()
    while (i < source.length) {
      const c = source[i++]
      if (c === '\\') i++
      if (c === '"') {
        try { return JSON.parse(source.slice(start, i)) } catch { invalid() }
      }
    }
    invalid()
  }
  function value(depth: number): unknown {
    if (depth > 48 || ++nodes > 1500000) throw Error('JSON structure exceeds viewer limits.')
    space()
    const c = source[i]
    if (c === '"') return string()
    if (c === '{') {
      i++
      const obj = Object.create(null)
      space()
      if (source[i] === '}') { i++; return obj }
      while (true) {
        space()
        const key = string()
        if (Object.hasOwn(obj, key)) throw Error('Duplicate JSON key.')
        space()
        if (source[i++] !== ':') invalid()
        obj[key] = value(depth + 1)
        space()
        if (source[i++] === '}') return obj
        if (source[i - 1] !== ',') invalid()
      }
    }
    if (c === '[') {
      i++
      const list: unknown[] = []
      space()
      if (source[i] === ']') { i++; return list }
      while (true) {
        list.push(value(depth + 1))
        space()
        if (source[i++] === ']') return list
        if (source[i - 1] !== ',') invalid()
      }
    }
    if (source.startsWith('null', i)) { i += 4; return null }
    if (source.startsWith('false', i)) { i += 5; return false }
    if (source.startsWith('true', i)) { i += 4; return true }
    const start = i
    if (c === '-') i++
    const digits = i
    while (i < source.length && source[i]! >= '0' && source[i]! <= '9') i++
    if (digits === i || i - digits > 39 || (i - digits > 1 && source[digits] === '0')) invalid()
    return BigInt(source.slice(start, i))
  }
  const result = value(0)
  space()
  if (i !== source.length) invalid()
  return result
}

export async function readLocal(file: Blob): Promise<ArrayBuffer> {
  if (file.size > LIMIT) throw Error('Choose a file of at most 16 MiB.')
  return file.arrayBuffer()
}

export async function digest(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw Error('Checking file hashes requires HTTPS or localhost.')
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}
