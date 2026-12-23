import { useState } from 'react'
import { ArrowRight, CheckCircle2, ChevronDown, CircleHelp, XCircle } from 'lucide-react'
import { project, type Projection, type Outcome, type Report, type Row } from './report'

export const labels = { accept: 'Accepted', reject: 'Rejected', undetermined: 'Undetermined' }
export function Badge({ value }: { value: Outcome }) {
  const Mark = { accept: CheckCircle2, reject: XCircle, undetermined: CircleHelp }[value]
  return <span className={'ev-badge ' + value}><Mark size={14}/>{labels[value]}</span>
}
const count = (x?: bigint) => x?.toLocaleString('en-US') ?? '—'
const friendly = (name: string) => name.replaceAll('_', ' ')
const titles: Record<string,string> = {
  pre_floor_peak_mismatches: 'Peak mismatches',
  recorded_oracle_match_flags: 'Reported oracle matches',
  two_token_cpu_p50: 'Two-token CPU median',
  compact_loopback_p50: 'Loopback median',
  scheduled_frames: 'Scheduled frames',
  scheduled_bytes_per_direction: 'Bytes per direction',
  full_size_projection: 'Full-size projection',
  projected_100ms_budget: 'Projected latency budget',
  final_vector_mismatches: 'Final vector mismatches',
  delivery_count_mismatches: 'Delivery count mismatches',
}
function millis(ns: bigint) {
  const hundredths = (ns + 5000n) / 10000n
  return count(hundredths / 100n) + (hundredths % 100n ? '.' + String(hundredths % 100n).padStart(2, '0') : '') + ' ms'
}
type Result = Report['checks'][number]
function format(n: bigint | undefined, unit: string) {
  if (n == null) return 'Unavailable'
  return unit === 'ns' ? millis(n) : count(n) + ' ' + unit
}
export function Summary({ report: r, inspect }: { report: Report, inspect: () => void }) {
  const d = r.trace?.divergence
  const failed = r.checks.find(c => c.outcome === 'reject')
  const budget = r.checks.find(c => c.operation === 'projected_latency_at_most' && c.unit === 'ns')
  const over = budget?.actual != null && budget.target != null && budget.actual > budget.target && budget.outcome === 'reject'
  const total = r.checks.find(c => c.operation === 'word_mismatches')
  const numeric = r.checks.filter(c => c.outcome === 'accept').length
  const proved = r.proof?.checks.filter(c => c.outcome === 'accept').length ?? 0
  return <section className="ev-summary">
    <div className="ev-flex ev-summary-title">
      <Badge value={r.result}/><span className="ev-mono">EXIT {String(r.exit)} · {friendly(r.source ?? 'source unavailable')}</span>
    </div>
    {over && budget.actual != null && budget.target != null ?
      <div className="ev-projection">
        <div><h2>Projected latency exceeds budget</h2>
          <p><strong>{millis(budget.actual - budget.target)}</strong> over the target. This is a projection under the recorded assumptions.</p>
        </div>
        <div className="ev-chart" aria-label="Projected latency compared with budget">
          <div className="ev-between"><span>Projection</span><b>{millis(budget.actual)}</b></div>
          <div className="ev-meter"><i style={{ width: Number(budget.target * 10000n / budget.actual) / 100 + '%' }}/></div>
          <div className="ev-between"><span>Budget</span><b>{millis(budget.target)}</b></div>
        </div>
      </div> :
      <div className="ev-projection">
        <div><h2>{d ? 'Execution diverged at step ' + d.seq : failed ? (Object.hasOwn(titles, failed.id) ? titles[failed.id] : friendly(failed.id)) :
          r.result === 'undetermined' ? 'Evidence is incomplete' : r.result === 'reject' ? 'The recorded run failed' :
          total ? 'Recorded comparisons passed' : 'Reported checks passed'}</h2>
          <p>{d ? 'History ' + d.history + ' · epoch ' + d.epoch + ' · ' + d.field :
            failed ? 'Reported ' + format(failed.actual, failed.unit) + ' against a target of ' + format(failed.target, failed.unit) + '.' :
            r.trace?.reason ?? r.integrity.reason}</p></div>
        {d ? <div className="ev-compare"><span>Expected <b>{d.expected}</b></span><ArrowRight size={16}/><span>Recorded <b>{d.actual}</b></span></div> :
          total && <div className="ev-compare"><span>Samples <b>{count(total.samples)}</b></span>
            <span>Mismatches <b>{count(total.actual)}</b></span></div>}
      </div>}
    <div className="ev-totals">
      <span>Input integrity <b className={r.integrity.outcome}>{labels[r.integrity.outcome]}</b></span>
      <span>Proofs accepted <b>{r.proof ? proved + ' / ' + r.proof.checks.length : 'No replay'}</b></span>
      <span>Checks accepted <b>{numeric} / {r.checks.length}</b></span>
      <span>Execution <b className={r.trace?.outcome}>{r.trace ? labels[r.trace.outcome] : 'No trace'}</b></span>
    </div>
    {(d || (total && total.outcome === 'reject')) && <button className="ev-jump" onClick={inspect}>
      {d ? 'Inspect divergence' : 'Inspect differing words'} <ArrowRight size={14}/></button>}
  </section>
}

function Scenario({ model, budget }: { model: Projection, budget: bigint }) {
  const [value, set] = useState(String(model.rtt))
  const valid = /^[0-9]{1,20}$/.test(value) && BigInt(value) < 2n ** 64n
  const ns = valid ? project(model, BigInt(value)) : undefined
  return <section className="ev-scenario">
    <h3>What if the round trip changed?</h3>
    <p>Hypothetical only. The saved verdict stays unchanged. Each of {count(model.frames)} frames uses half a round trip.
      Fixed work is {millis(model.fixed)} and {count(model.bytes)} bytes travel at {count(model.rate)} Gbit/s.</p>
    <div className="ev-flex">
      <label>Round trip (ns) <input aria-label="Round trip (ns)" type="text" inputMode="numeric" maxLength={20}
        value={value} onChange={e => set(e.target.value)}/></label>
      <button onClick={() => set(String(model.rtt))}>Reset</button>
    </div>
    <output aria-live="polite">{ns == null ? 'Enter an unsigned 64-bit integer.' :
      ns >= 2n ** 64n ? 'Projection exceeds 64 bits.' :
      millis(ns) + ' · ' + count(ns) + ' ns · ' + (ns <= budget ? 'Within budget' : 'Over budget')}</output>
  </section>
}
function CheckRow({ row: c, projection }: { row: Result, projection?: Projection }) {
  return <details className="ev-detail">
    <summary className="ev-check-grid"><span><ChevronDown size={14}/>{Object.hasOwn(titles, c.id) ? titles[c.id] : friendly(c.id)}</span>
      <span>{format(c.actual, c.unit)}</span><span>{format(c.target, c.unit)}</span><Badge value={c.outcome}/></summary>
    <div className="ev-inner">
      <p>{c.reason}</p>
      <dl><dt>Check ID</dt><dd>{c.id}</dd><dt>Method</dt><dd>{friendly(c.method)} · {c.operation}</dd>
        <dt>Actual / target</dt><dd>{count(c.actual)} / {count(c.target)} {c.unit}</dd>
        <dt>Samples / expected</dt><dd>{count(c.samples)} / {count(c.expectedSamples)}</dd></dl>
      {projection && c.operation === 'projected_latency_at_most' && c.unit === 'ns' && c.target != null &&
        <Scenario model={projection} budget={c.target}/>}
    </div>
  </details>
}
export function Checks({ report, projection }: { report: Report, projection?: Projection }) {
  return <><div className="ev-check-grid ev-head"><span>Comparison</span><span>Actual</span><span>Target</span><span>Verdict</span></div>
    {report.checks.map((c,i) => <CheckRow row={c} projection={projection} key={i}/>)}
    <p className="ev-note">Expand a row for its exact values, sample count and method. Nanoseconds are rounded to milliseconds in the table.</p></>
}
export function Proofs({ report: r }: { report: Report }) {
  if (!r.proof?.checks.length) return <p className="ev-note">No formal replay is present in this report. Only Scribe can run the trusted proof project.</p>
  return <><p className="ev-note">{r.proof.scope} {r.proof.toolchain}</p>
    {r.proof.checks.map((c,i) => <details key={i} className="ev-detail">
      <summary className="ev-between"><span><ChevronDown size={14}/>{c.name}</span><Badge value={c.outcome}/></summary>
      <div className="ev-inner"><code>{c.statement}</code><p>{c.reason}</p><dl>
        <dt>Declared trust</dt><dd>{c.trust ?? 'Unspecified'}</dd><dt>Method performed</dt><dd>{friendly(c.method)}</dd>
        <dt>Axioms</dt><dd>{c.axioms.join(', ') || 'None declared'}</dd>
        <dt>Artifact</dt><dd>{c.source} · {c.sha}</dd><dt>Receipt pointer</dt><dd>{c.pointer}</dd>
      </dl></div></details>)}</>
}
export function Scope({ report: r }: { report: Report }) {
  const all = [...r.gaps, ...(r.proof?.gaps ?? [])]
  return <div className="ev-text">
    <h3>Open questions</h3>{!all.length && <p>No coverage gaps supplied.</p>}
    {all.map((g,i) => <div key={i}><b>{g.scope}</b> · {friendly(g.coverage)}<p>{g.reason}</p></div>)}
    <h3>Limitations</h3>{[...r.limitations, r.proof?.limitations].map((item,i) => item && <p key={i}>{item}</p>)}
    <h3>Assumptions</h3>{[...r.assumptions, ...(r.proof?.assumptions ?? [])].map((item,i) => <p key={i}>{item}</p>)}
  </div>
}

function Observation({ row, report }: { row: Row, report: Report }) {
  const [word, pick] = useState(Math.max(0,row.mismatch))
  const d = report.trace?.divergence
  const mismatch = row.output[word] !== row.reference[word]
  return <>
    {row.steps.map((s, i) => {
      const hit = d && d.history === row.history && d.epoch === row.epoch && d.seq === s.seq
      return <details className={'ev-detail ev-step' + (hit ? ' ev-hit' : '')} open={!!hit} key={i}>
        <summary><span><ChevronDown size={14}/> {i} · {s.kind} {s.owner?.toString()}</span>
          <span>{s.before} → {s.after}</span>
          <span>{hit ? 'Divergence' : s.accepted.length ? 'Accepted' : s.observed.length ? 'Observed only' : '—'}</span></summary>
        <div className="ev-inner">
          {hit && <p>{d.field} · Expected {d.expected} · Recorded {d.actual}</p>}
          <dl><dt>Payload</dt><dd>{s.payload ?? 'None'}</dd><dt>Observed</dt><dd>{s.observed[0] ?? 'None'}</dd>
            <dt>Accepted</dt><dd>{s.accepted[0] ?? 'None'}</dd></dl>
        </div>
      </details>
    })}
    <div className="ev-text">
      <h3>Word comparison</h3>
      <div className="ev-flex"><label>Word index <input aria-label="Word index" type="number" min={0} max={row.output.length-1}
        value={word} onChange={e => { const n = e.target.valueAsNumber
          if (Number.isInteger(n) && n >= 0 && n < row.output.length) pick(n)
        }}/></label><span>of {row.output.length} words · {report.population?.encoding}</span>
        {row.mismatch >= 0 && <button onClick={() => pick(row.mismatch)}>First mismatch</button>}</div>
      <dl><dt>Recorded</dt><dd className={mismatch ? 'reject' : ''}>{row.output[word]}</dd>
        <dt>Reference</dt><dd>{row.reference[word]}</dd></dl>
      <p>{mismatch ? 'This word differs.' : 'This word matches.'} Comparison uses the supplied reference.</p>
    </div>
  </>
}
export function Execution({ report, rows, sources }: { report: Report, rows?: Row[], sources: () => void }) {
  const c = report.trace, d = c?.divergence
  const initial = rows?.findIndex(r => d ? d.history === r.history && d.epoch === r.epoch : r.mismatch >= 0)
  const [index, select] = useState(Math.max(0,initial ?? 0))
  const row = rows?.[index]
  return <>
    <div className="ev-text">
      {c ? <>
        <div className="ev-flex"><Badge value={c.outcome}/><b>{c.contract.resource}</b> · {c.contract.binding}</div>
        <p>{c.reason}</p><p>{count(c.steps)} local steps · {count(c.lean)} Lean steps · {count(c.observations)} observed · {count(c.accepts)} accepted</p>
        <p>{c.model} · {c.execution ? friendly(c.execution) : c.lean ? 'Execution method unspecified' : 'No Lean execution'}</p>
        {d && <p className="reject">First divergence at step {String(d.seq)} · {d.field} · Expected {d.expected} · Recorded {d.actual}</p>}
      </> : <p>No reservation trace was reported. Only supplied comparison words can be inspected.</p>}
      {!rows ? <button onClick={sources}>Attach matching evidence <ArrowRight size={14}/></button> :
        row ? <div className="ev-flex ev-selector">
          <button disabled={index === 0} onClick={() => select(index-1)}>Previous</button>
          <select aria-label="History and epoch" value={index} onChange={e => select(Number(e.target.value))}>
            {rows.map((r,i) => <option key={i} value={i}>History {String(r.history)} · Epoch {String(r.epoch)}</option>)}
          </select>
          <button disabled={index === rows.length-1} onClick={() => select(index+1)}>Next</button>
          <span>{index+1} / {rows.length}</span>
        </div> : <p>No observation rows in these inputs.</p>}
    </div>
    {row && <Observation key={index} row={row} report={report}/>}
  </>
}
