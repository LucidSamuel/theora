import { digest, parseExact } from './json'

export type Outcome = 'accept' | 'reject' | 'undetermined'
type Obj = Record<string, unknown>
function requireField(ok: unknown, message = 'Malformed report or evidence.'): asserts ok {
  if (!ok) throw Error(message)
}
function object(x: unknown): Obj {
  requireField(x && typeof x === 'object' && !Array.isArray(x))
  return x as Obj
}
function array(x: unknown, limit = 4096): unknown[] {
  requireField(Array.isArray(x) && x.length <= limit)
  return x
}
function str(x: unknown) {
  requireField(typeof x === 'string' && x.length <= 65536)
  return x
}
function uint(x: unknown) {
  requireField(typeof x === 'bigint' && x >= 0n && x < 2n ** 64n, 'Invalid unsigned 64-bit integer.')
  return x
}
function hash(x: unknown) {
  const id = str(x)
  requireField(/^[a-f0-9]{64}$/.test(id), 'Invalid SHA-256 label.')
  return id
}
function outcome(x: unknown): Outcome {
  requireField(x === 'accept' || x === 'reject' || x === 'undetermined', 'Invalid verdict.')
  return x
}
function optional<T>(x: unknown, parse: (v: unknown) => T) {
  return x == null ? undefined : parse(x)
}
function verdict(x: unknown) {
  const r = object(x)
  return { outcome: outcome(r.outcome), reason: str(r.reason), method: str(r.method) }
}
function gaps(x: unknown) {
  return array(x ?? []).map(item => {
    const g = object(item)
    return { scope: str(g.scope), reason: str(g.reason), coverage: str(g.coverage) }
  })
}
function check(x: unknown) {
  const c = object(x)
  const spec = object(c.check)
  return { ...verdict(c), id: str(spec.id), unit: str(spec.unit), operation: str(spec.operation),
    actual: optional(c.actual, uint), target: optional(c.target, uint),
    samples: optional(c.sample_count, uint), expectedSamples: optional(spec.expected_samples, uint) }
}
function formal(x: unknown) {
  const f = object(x)
  const run = object(f.run)
  const subject = object(f.subject)
  const params = object(subject.parameters ?? {})
  return {
    claim: str(subject.claim_id), packageHash: hash(subject.package_sha256),
    receipt: optional(run.receipt_sha256, hash), toolchain: optional(run.toolchain, str),
    revision: optional(subject.declared_revision, str),
    scope: optional(params.scope, str), limitations: optional(params.limitations, str),
    assumptions: [...array(f.assumptions ?? []).map(str), ...(params.assumptions == null ? [] : [str(params.assumptions)])],
    gaps: gaps(f.gaps),
    checks: array(f.checks).map(item => {
      const p = object(item)
      return { ...verdict(p), name: str(p.declaration), statement: str(p.statement),
        trust: optional(p.declared_trust, str), axioms: array(p.axioms).map(str),
        source: str(p.artifact_id), sha: hash(p.artifact_sha256), pointer: str(p.evidence_pointer) }
    }),
  }
}
export function describe(x: unknown): string {
  if (x == null) return 'Missing'
  if (typeof x !== 'object') return String(x)
  if (!Array.isArray(x) && typeof object(x).kind === 'string') {
    const o = object(x)
    return str(o.kind) + (o.owner == null ? '' : ' · owner ' + uint(o.owner))
  }
  return JSON.stringify(x, (_, v) => typeof v === 'bigint' ? v.toString() : v)
}
function divergence(x: unknown) {
  const d = object(x)
  return { history: uint(d.history), epoch: uint(d.epoch), seq: uint(d.seq), field: str(d.field),
    expected: describe(d.expected), actual: describe(d.actual) }
}
function contract(x: unknown) {
  const c = object(x)
  const schema = str(c.schema)
  requireField(['scribe-reservation-v1', 'scribe-reservation-v2'].includes(schema), 'Unsupported reservation schema.')
  const binding = str(c.binding)
  requireField(['accepted_output_sha256', 'transitions_only'].includes(binding), 'Unsupported output binding.')
  const steps = uint(c.steps_per_epoch)
  requireField(steps > 0n && steps <= 4096n)
  return { schema, resource: str(c.resource), steps, binding }
}
function correspondence(x: unknown) {
  const c = object(x)
  return { ...verdict(c), contract: contract(c.contract), steps: uint(c.steps_checked), lean: uint(c.lean_steps),
    observations: uint(c.recorded_observations), accepts: uint(c.recorded_acceptances),
    model: str(c.model), adapter: hash(c.adapter_sha256), execution: optional(c.lean_execution, str),
    divergence: optional(c.first_divergence, divergence) }
}
function population(x: unknown) {
  const p = object(x)
  const encoding = str(p.encoding)
  requireField(['u128_hex_be', 'i128_hex_be'].includes(encoding), 'Unsupported word encoding.')
  const result = { history: uint(p.first_history), epoch: uint(p.first_epoch),
    histories: uint(p.histories), perHistory: uint(p.epochs_per_history), words: uint(p.words_per_epoch), encoding }
  requireField(result.histories > 0n && result.perHistory > 0n && result.words > 0n)
  return result
}
export function parseReport(bytes: ArrayBuffer) {
  const r = object(parseExact(bytes))
  requireField(r.schema === 'scribe-evidence-report-v1', 'Unsupported report. Choose a scribe-evidence-report-v1 JSON file.')
  const result = outcome(r.outcome)
  const exit = uint(r.exit_code)
  requireField(exit === { accept: 0n, undetermined: 1n, reject: 2n }[result], 'Verdict and exit code disagree.')
  const input = object(r.input)
  const proof = optional(r.formal, formal)
  const checks = array(r.checks).map(check)
  const integrity = verdict(r.artifact_integrity)
  const trace = optional(r.correspondence, correspondence)
  const sections = [integrity, ...checks, ...(proof?.checks ?? []), ...(trace ? [trace] : [])]
  requireField(checks.length && !sections.some(c => (c.outcome === 'reject' && result !== 'reject') ||
    (result === 'accept' && c.outcome !== 'accept')), 'Contradictory or missing check results.')
  const actual = optional(r.actual_sha256, hash)
  const expected = hash(input.sha256)
  requireField(integrity.outcome !== 'accept' || actual === expected, 'Input integrity conflicts with file hashes.')
  const claimHash = optional(r.required_claim_sha256, hash)
  const claim = optional(r.required_claim_id, str)
  if (proof) requireField((!claimHash || claimHash === proof.packageHash) && (!claim || claim === proof.claim),
    'Companion proof identity mismatch.')
  return {
    result, exit, experiment: str(r.experiment), source: optional(r.declared_source, str),
    checker: str(object(r.checker).version), manifest: hash(r.manifest_sha256),
    expected, actual, path: str(input.path), claimHash, claim, integrity, proof, trace, checks,
    population: optional(r.population, population), count: optional(r.observation_count, uint),
    gaps: gaps(r.gaps), assumptions: array(r.assumptions ?? []).map(str), limitations: array(r.limitations ?? []).map(str),
  }
}
export type Report = ReturnType<typeof parseReport>

function slot(x: unknown) {
  const s = object(x)
  requireField(['fresh', 'reserved', 'retired', 'spent'].includes(str(s.kind)))
  if (s.kind === 'reserved') uint(s.owner)
  else requireField(s.owner === undefined)
  return describe(x)
}
function step(x: unknown) {
  const s = object(x)
  const a = object(s.action)
  const kind = str(a.kind)
  requireField(['reserve', 'deliver', 'restart', 'retire'].includes(kind))
  return { seq: uint(s.seq), kind, before: slot(s.before), after: slot(s.after),
    owner: ['reserve', 'deliver'].includes(kind) ? uint(a.owner) : undefined,
    payload: kind === 'deliver' ? hash(a.payload) : undefined,
    observed: array(s.observed, 1).map(hash), accepted: array(s.accepted, 1).map(hash) }
}
function word(x: unknown) {
  const value = str(x)
  requireField(/^[0-9a-f]{32}$/.test(value), 'Expected a canonical 128-bit word.')
  return value
}
function observation(x: unknown) {
  const row = object(x)
  const trace = optional(row.trace, object)
  const history = uint(row.history), epoch = uint(row.epoch)
  if (trace) requireField(uint(trace.history) === history && uint(trace.epoch) === epoch, 'Trace identity mismatch.')
  const output = array(row.output, 500000).map(word)
  const reference = array(row.reference, 500000).map(word)
  return { history, epoch, output, reference, mismatch: output.findIndex((w, i) => w !== reference[i]),
    steps: trace ? array(trace.steps).map(step) : [], resource: trace ? str(trace.resource) : undefined }
}
export type Row = ReturnType<typeof observation>

// Exact bytes first. A matching pair can explain a reported failure, including
// a wrong post-state. Never turn local consistency into a new proof verdict.
export async function attach(report: Report, manifest: ArrayBuffer, input: ArrayBuffer) {
  requireField(report.integrity.outcome === 'accept', 'Report lacks matching input integrity. Timeline unavailable.')
  requireField(await digest(manifest) === report.manifest, 'Manifest SHA-256 mismatch.')
  requireField(await digest(input) === report.actual, 'Measurement SHA-256 mismatch.')
  const m = object(parseExact(manifest))
  const data = object(parseExact(input))
  requireField(m.schema_version === 1n && m.experiment === report.experiment &&
    object(m.input).sha256 === report.expected && object(m.input).path === report.path &&
    (m.claim_sha256 ?? undefined) === report.claimHash && (m.claim_id ?? undefined) === report.claim &&
    (!report.source || data.source === report.source), 'Manifest or input identity mismatch.')
  const spec = array(m.checks)
  requireField(spec.length === report.checks.length && report.checks.every((c, i) => {
    const entry = object(spec[i])
    return entry.id === c.id && entry.unit === c.unit && entry.operation === c.operation &&
      (entry.expected == null || c.target === entry.expected)
  }), 'Report checks disagree with manifest.')
  const pop = optional(m.population, population)
  function same(a: Obj | undefined, b: Obj | undefined) {
    return a && b ? Object.keys(a).every(k => a[k] === b[k]) : a === b
  }
  requireField(same(pop, report.population) && same(optional(m.reservation, contract), report.trace?.contract),
    'Report and manifest describe different observations.')
  const rows = array(data.observations ?? [], 100000).map(observation)
  if (pop) {
    requireField(BigInt(rows.length) === pop.histories * pop.perHistory &&
      (report.count == null || report.count === BigInt(rows.length)), 'Unexpected observation count.')
    rows.forEach((row, index) => {
      requireField(row.history === pop.history + BigInt(index) / pop.perHistory &&
        row.epoch === pop.epoch + BigInt(index), 'Unexpected history or epoch.')
      requireField(BigInt(row.output.length) === pop.words && row.reference.length === row.output.length,
        'Word count mismatch.')
      if (report.trace) requireField(row.resource === report.trace.contract.resource &&
        BigInt(row.steps.length) === report.trace.contract.steps && row.steps.every((s,i) => s.seq === BigInt(i)),
        'Trace resource, length or order mismatch.')
      else requireField(!row.resource, 'Undeclared trace.')
    })
  } else requireField(!rows.length, 'Undeclared observation population.')
  return { rows, projection: projection(data) }
}

function projection(data: Obj) {
  if (!data.projection || !data.frame_bytes) return
  const model = object(data.projection)
  if (model.fixed_ns == null || model.rtt_ns == null || !model.link_gbps) return
  const frames = array(data.frame_bytes, 500000).map(uint)
  return { fixed: uint(model.fixed_ns), rtt: uint(model.rtt_ns), rate: uint(model.link_gbps),
    frames: BigInt(frames.length), bytes: frames.reduce((a, b) => a + b, 0n) }
}
export type Evidence = Awaited<ReturnType<typeof attach>>
export type Projection = NonNullable<Evidence['projection']>

// Keep half-round trips and link serialization as a single rational expression.
// Round once at the nanosecond boundary, as in Scribe's projected_ns.
export function project(model: Projection, rtt: bigint) {
  const { fixed, frames, bytes, rate } = model
  const numerator = frames * rtt * rate + bytes * 16n
  return fixed + (numerator + 2n * rate - 1n) / (2n * rate)
}
