import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { digest, LIMIT, parseExact, readLocal } from '@/evidence/json'
import { attach, parseReport, project } from '@/evidence/report'

const encode = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer
function fixture(name = 'candidate', part = 'report') {
  return new Uint8Array(readFileSync('public/evidence/' + name + '/' + part + '.json')).buffer
}
function raw(name = 'candidate', part = 'report') {
  return new TextDecoder().decode(fixture(name, part))
}
async function load(name: string) {
  const report = parseReport(fixture(name))
  const files = await attach(report, fixture(name, 'evidence'), fixture(name, 'measurements'))
  return { report, ...files }
}
describe('Scribe review fixtures', () => {
  it.each([
    ['e02-r4', 'reject', 128, undefined],
    ['candidate', 'accept', 128, 1024n],
    ['wrong-reference', 'reject', 1, 8n],
    ['broken-recovery', 'reject', 1, 5n],
    ['recovery-retry', 'accept', 2, 8n],
    ['bounded', 'accept', 1296, 5184n],
  ] as const)('reads exact bytes and independent verdicts for %s', async (name, verdict, length, steps) => {
    const { report, rows } = await load(name)
    expect(report.result).toBe(verdict)
    expect(report.proof?.checks).toHaveLength(5)
    expect(report.proof?.checks.every(c => c.method === 'kernel_replay' && c.trust === 'kernel')).toBe(true)
    expect(report.proof?.checks[4]?.name).toContain('restart_burns_reservation')
    expect(report.trace?.lean).toBe(steps)
    expect(rows).toHaveLength(length)
    expect(report.gaps.length).toBeGreaterThan(0)
  })
  it('keeps the projected budget verdict fixed across hypothetical RTTs', async () => {
    const { report, projection } = await load('e02-r4')
    expect(project(projection!, projection!.rtt)).toBe(153564841n)
    expect(project(projection!, 843484n)).toBeLessThanOrEqual(100000000n)
    expect(project(projection!, 843485n)).toBeGreaterThan(100000000n)
    expect(report.checks.at(-1)).toMatchObject({ outcome: 'reject', actual: 153564841n, target: 100000000n })
  })
  it('keeps every candidate and reference word lossless', async () => {
    const { rows } = await load('candidate')
    expect(fixture('candidate', 'measurements').byteLength).toBeGreaterThan(2 ** 21)
    expect(rows.flatMap(r => r.output)).toHaveLength(33792)
    expect(rows.every(r => r.mismatch === -1)).toBe(true)
    expect(rows.some(r => r.output.some(word => BigInt('0x' + word) >= 2n**127n))).toBe(true)
  })
  it('locates an altered reference without rejecting the matching execution', async () => {
    const { report, rows } = await load('wrong-reference')
    expect(rows[0]?.mismatch).toBe(0)
    expect(report.trace?.outcome).toBe('accept')
    expect(report.checks[0]?.actual).toBe(1n)
  })
  it('finds a divergent restart despite a passing numerical check', async () => {
    const { report, rows } = await load('broken-recovery')
    expect(report.checks[0]?.outcome).toBe('accept')
    expect(report.trace?.divergence).toMatchObject({ expected: 'spent', actual: 'fresh', seq: 2n })
    expect(rows[0]?.steps[2]).toMatchObject({ kind: 'restart', after: 'fresh' })
  })
  it('distinguishes observations and acceptances', async () => {
    const { rows } = await load('recovery-retry')
    expect(rows[0]?.steps[1]?.after).toBe('retired')
    expect(rows[1]?.steps[3]?.observed).toHaveLength(1)
    expect(rows[1]?.steps[3]?.accepted).toHaveLength(0)
  })
})

describe('local reader', () => {
  it('handles reports that omit optional proof, execution and population details', () => {
    const doc = JSON.parse(raw())
    for (const key of ['formal','correspondence','population','gaps','required_claim_id','required_claim_sha256']) delete doc[key]
    const result = parseReport(encode(JSON.stringify(doc)))
    expect(result.proof).toBeUndefined()
    expect(result.trace).toBeUndefined()
    expect(result.gaps).toEqual([])
  })
  it('preserves adjacent 64-bit identifiers above the safe integer range', () => {
    expect(parseExact(encode('[9007199254740992,9007199254740993,18446744073709551615]')))
      .toEqual([9007199254740992n,9007199254740993n,18446744073709551615n])
    const report = parseReport(encode(raw().replace('"first_history": 0', '"first_history": 18446744073709551615')))
    expect(report.population?.history).toBe(18446744073709551615n)
    expect(() => parseReport(encode(raw().replace('"first_history": 0', '"first_history": 18446744073709551616')))).toThrow()
  })
  it.each(['{"a":1,"\\u0061":2}', '["unterminated]', '[1,]', '001', '1e30', 'true false', '['.repeat(50) + ']'.repeat(50)])
    ('rejects ambiguous or invalid JSON %s', text => expect(() => parseExact(encode(text))).toThrow())
  it('rejects invalid UTF-8 and bounds file reads before decoding', async () => {
    expect(() => parseExact(new Uint8Array([0xff]).buffer)).toThrow()
    await expect(readLocal(new Blob([new ArrayBuffer(LIMIT+1)]))).rejects.toThrow(/16 MiB/)
  })
  it('rejects unsupported schemas and inconsistent verdicts', () => {
    expect(() => parseReport(encode(raw().replace('scribe-evidence-report-v1','unknown')))).toThrow(/Unsupported/)
    expect(() => parseReport(encode(raw().replace('"exit_code": 0','"exit_code": 2')))).toThrow(/disagree/)
    expect(() => parseReport(encode(raw().replace('"outcome": "accept"','"outcome": "reject"')))).toThrow(/Contradictory/)
  })
  it('requires exact file bytes including trailing whitespace', async () => {
    const r = parseReport(fixture())
    const manifest = fixture('candidate','evidence')
    await expect(attach(r, fixture('wrong-reference','evidence'), fixture('candidate','measurements'))).rejects.toThrow(/Manifest SHA/)
    await expect(attach(r, manifest, encode(raw('candidate','measurements')+' '))).rejects.toThrow(/Measurement SHA/)
  })
  it('rejects a repinned trace with another identity', async () => {
    const r = parseReport(fixture('broken-recovery'))
    const original = raw('broken-recovery','measurements')
    const input = encode(original.replace('"trace": {"resource": "synthetic-final-output"', '"trace": {"resource": "other"'))
    const hash = await digest(input)
    const m = encode(raw('broken-recovery','evidence').replace(r.expected,hash))
    const changed = { ...r, actual: hash, expected: hash, manifest: await digest(m) }
    await expect(attach(changed, m, input)).rejects.toThrow(/resource/)
  })
})
