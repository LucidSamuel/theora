import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, FileUp, Fingerprint, LockKeyhole, Moon, Sun, XCircle } from 'lucide-react'
import { useTheme } from '@/hooks/useTheme'
import { attach, parseReport, type Report, type Evidence as Inputs } from '@/evidence/report'
import { digest, readLocal } from '@/evidence/json'
import { Checks, Execution, Proofs, Scope, Summary } from '@/evidence/Review'
import '@/evidence/viewer.css'

const examples = [
  ['e02-r4', 'Latency budget', 'E02-R4 · Projection', false],
  ['candidate', 'Seeded inference', '128 output vectors', true],
  ['wrong-reference', 'Changed reference', 'One word differs', false],
  ['broken-recovery', 'Faulty recovery', 'Reopened slot', false],
  ['recovery-retry', 'Restart & retry', 'Two focused histories', true],
  ['bounded', 'Bounded histories', '1,296 schedules', true],
] as const
type Example = typeof examples[number]
type Review = { report: Report, evidence?: Inputs, example?: Example, file?: string }
const tabs = ['Checks', 'Theorems', 'Execution', 'Scope', 'Sources'] as const
type Tab = typeof tabs[number]

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not read the selected evidence.'
}
async function sample(example: Example, signal: AbortSignal) {
  // Only bundled case identifiers may select a URL. Imported fields never do.
  async function get(name: string) {
    const response = await fetch('/evidence/' + example[0] + '/' + name + '.json', { signal })
    if (!response.ok) throw Error('Bundled example unavailable.')
    return readLocal(await response.blob())
  }
  const [bytes, manifest, measurements] = await Promise.all([get('report'), get('evidence'), get('measurements')])
  const report = parseReport(bytes)
  return { example, report, evidence: await attach(report, manifest, measurements) }
}

function Sources({ review, bind }: { review: Review, bind: (evidence: Inputs) => void }) {
  const { report: r } = review
  const [manifest, manifestFile] = useState<File>()
  const [input, inputFile] = useState<File>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [receipt, result] = useState('')
  const checking = useRef(0)
  async function load() {
    if (!manifest || !input) return
    setPending(true)
    setError('')
    try { bind(await attach(r, await readLocal(manifest), await readLocal(input))) }
    catch (err) { setError(message(err)) }
    finally { setPending(false) }
  }
  async function match(file: File) {
    const id = ++checking.current
    result('Checking…')
    try {
      const sha = await digest(await readLocal(file))
      if (checking.current === id) result(sha === r.proof?.receipt ? 'Receipt bytes match the reported digest.' : 'Receipt SHA-256 mismatch.')
    } catch (err) { if (checking.current === id) result(message(err)) }
  }
  return <div className="ev-text">
    <h3>Evidence files</h3>
    {review.evidence ? <p className="accept">Manifest and measurement bytes match the report.</p> :
      <><p>Choose the trusted manifest and its original input. Theora compares their SHA-256 digests locally. Each file can be up to 16 MiB.</p>
        <label>Manifest · evidence.json<input type="file" disabled={pending} onChange={e => manifestFile(e.target.files?.[0])}/></label>
        <label>Input · {r.path}<input type="file" disabled={pending} onChange={e => inputFile(e.target.files?.[0])}/></label>
        <button onClick={load} disabled={pending || !manifest || !input}>Check and attach</button>
        {error && <p className="reject" role="alert">{error}</p>}</>}
    <p>A match identifies the files referenced by this report. It cannot authenticate the recorder or the report.</p>
    <dl>
      <dt>Experiment</dt><dd>{r.experiment}</dd><dt>Input integrity</dt><dd>{r.integrity.reason}</dd>
      <dt>Manifest SHA-256</dt><dd>{r.manifest}</dd>
      <dt>Expected input</dt><dd>{r.expected}</dd><dt>Reported input</dt><dd>{r.actual ?? 'Missing'}</dd>
      <dt>Required claim</dt><dd>{r.claim ?? 'None'}</dd><dt>Claim SHA-256</dt><dd>{r.claimHash ?? 'None'}</dd>
      <dt>Declared revision</dt><dd>{r.proof?.revision ?? 'Unavailable'} · provenance unverified</dd>
      {r.trace && <><dt>Trace contract</dt><dd>{r.trace.contract.schema}</dd><dt>Adapter SHA-256</dt><dd>{r.trace.adapter}</dd></>}
    </dl>
    <h3>Formal receipt</h3>
    {r.proof?.receipt ? <>
      <code>{r.proof.receipt}</code>
      <p>Optional, local digest comparison only. Keep the receipt private. Its scope is the formal claim. Use the Scribe CLI with a trusted project for fresh replay.</p>
      <label>Compare receipt<input type="file" onChange={e => { const f = e.target.files?.[0]; if (f) void match(f) }}/></label>
      <p role="status">{receipt}</p>
    </> : <p>No receipt digest in this report.</p>}
  </div>
}

function Document({ initial }: { initial: Review }) {
  const [review, update] = useState(initial)
  const [tab, change] = useState<Tab>('Checks')
  const { report, example, evidence } = review
  return <article>
    <div className="ev-between ev-meta"><span>{example ? 'Example' : 'Imported report'} · Scribe {report.checker}</span>
      <span><Fingerprint size={14}/>{evidence ? 'Files matched' : 'Report only'}</span></div>
    <h1>{example?.[1] ?? report.experiment}</h1>
    <p className="ev-sub">{example ? report.experiment : review.file}</p>
    <Summary report={report} inspect={() => change('Execution')}/>
    <nav className="ev-tabs" aria-label="Evidence sections">
      {tabs.map(t => <button key={t} aria-pressed={t === tab} onClick={() => change(t)}>{t}
        {t === 'Checks' && <small>{report.checks.length}</small>}
        {t === 'Theorems' && <small>{report.proof?.checks.length ?? 0}</small>}
      </button>)}
    </nav>
    {tab === 'Checks' && <Checks report={report} projection={evidence?.projection}/>}
    {tab === 'Theorems' && <Proofs report={report}/>}
    {tab === 'Execution' && <Execution report={report} rows={evidence?.rows} sources={() => change('Sources')}/>}
    {tab === 'Scope' && <Scope report={report}/>}
    {tab === 'Sources' && <Sources review={review} bind={data => { update({ ...review, evidence: data }); change('Execution') }}/>}
  </article>
}

type Selection = Example | File
export default function Evidence() {
  const { theme, toggle } = useTheme()
  const [selection, select] = useState<Selection>(examples[0])
  const [loaded, show] = useState<{ selection: Selection, review?: Review, error?: string }>()
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const prev = document.title
    document.title = 'Scribe evidence · Theora'
    return () => { document.title = prev }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const data = selection instanceof File ?
      readLocal(selection).then(bytes => ({ file: selection.name, report: parseReport(bytes) })) :
      sample(selection, signal)
    data.then(review => { if (!signal.aborted) show({ selection, review }) })
      .catch(error => { if (!signal.aborted) show({ selection, error: message(error) }) })
    return () => controller.abort()
  }, [selection])
  return <div className="ev-page">
    <header><div className="ev-between">
      <div className="ev-flex"><a href="/" className="ev-logo">∴ theora</a><span className="ev-slash">/</span> Scribe evidence</div>
      <div className="ev-flex"><button aria-label="Toggle theme" onClick={toggle}>{theme === 'dark' ? <Sun size={16}/> : <Moon size={16}/>}</button>
        <button className="ev-primary" onClick={() => picker.current?.click()}><FileUp size={16}/> Open report</button></div>
      <input hidden ref={picker} type="file" accept=".json,application/json" aria-label="Open Scribe report"
        onChange={e => { const f = e.target.files?.[0]; if (f) select(f); e.target.value = '' }}/>
    </div></header>
    <main>
      <aside>
        <div className="ev-kicker">Review cases</div>
        <nav aria-label="Review cases">
          {examples.map(item => {
            const Mark = item[3] ? CheckCircle2 : XCircle
            return <button key={item[0]} onClick={() => select(item)} aria-pressed={item === selection}>
              <Mark size={16} aria-label={item[3] ? 'Accepted' : 'Rejected'} className={item[3] ? 'accept' : 'reject'}/>
              <span>{item[1]}<small>{item[2]}</small></span>
            </button>
          })}
        </nav>
        <div className="ev-privacy"><b><LockKeyhole size={14}/> Read-only viewer</b>
          <p>Shows saved Scribe results. No Lean replay runs here. Files you open stay in this tab.</p>
          {selection instanceof File && <button onClick={() => select(examples[0])}><ArrowLeft size={14}/> Close report</button>}
        </div>
      </aside>
      {loaded?.selection !== selection ? <p role="status">Reading report…</p> :
        loaded.review ? <Document key={loaded.review.example?.[0] ?? 'local'} initial={loaded.review}/> :
          <article role="alert"><h2>Cannot open evidence</h2><p>{loaded.error}</p>
            <p>Open a Scribe report first. Add the manifest and measurements under Sources.</p></article>}
    </main>
  </div>
}
