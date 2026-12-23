# Reviewing Scribe evidence

Run `npm run dev` and open `/evidence`. The viewer reads a saved report.
Scribe remains responsible for fresh theorem replay and experimental checks.
A report can be incomplete, forged or out of date. Matching digests establish
which files the report refers to. They cannot authenticate a report.

## Inspect an example

| Case | What to look for |
|---|---|
| Latency budget | Five theorems passed. Expand the rejected budget row to see 153,564,841 ns projected against a 100,000,000 ns budget. Try an 800,000 ns round trip. The hypothetical changes while the saved rejection stays put. |
| Seeded inference | Check the 33,792 comparison words across 128 epochs. These are synthetic outputs from a separate capture. The original R4 record contains peaks. |
| Changed reference | Inspect the first differing word. The delivery sequence still agrees with the model. |
| Faulty recovery | Inspect the highlighted restart at step 2. The receiver reports fresh where spent was expected. The delivery count passes independently. |
| Restart & retry | Compare permanent retirement in history 0 with the changed retry in history 1. The second payload was observed and refused. |
| Bounded histories | Inspect any of the 1,296 schedules. The interpreter covers 5,184 recorded steps across this finite action set. |

**Theorems** shows the exact statement, axioms, artifact digest, declared
trust, recorded method and receipt pointer. **Scope** lists assumptions,
limitations and coverage gaps. Passing checks do not establish hardware
execution, privacy or production performance.

## Read your own report

1. Choose **Open report** and select a Scribe v1 JSON report. You can inspect
   summary results without supplying other files. Missing sections remain
   unavailable. A reported acceptance describes the saved run.
2. In **Sources**, choose a trusted manifest and its input independently.
   The viewer compares hashes of the original bytes, checks identifiers,
   dimensions and order, and withholds the detailed timeline on mismatch.
   A rejected report remains readable even when the attachments cannot be used.
3. If a receipt digest is present, optionally select the private receipt to
   compare its bytes locally. This only identifies the formal receipt.
   Keep it private. Use the Scribe CLI separately for fresh replay.
4. Close the report or switch cases to clear the review. Local file contents
   are never sent to a server, saved to browser storage or encoded in URLs.
   The examples load from fixed same-origin paths. Imported fields cannot
   trigger network requests or execute project code.

The limit is 16 MiB per file. Use localhost or HTTPS for Web Crypto. The reader
accepts integer JSON, rejects duplicate keys and preserves unsigned 64-bit
quantities with BigInt. It displays canonical 128-bit words as hex strings.
Additional resource limits include depth 48, 1.5 million JSON values,
100,000 observations and 4,096 steps per history and epoch. The RTT estimate
uses fixed time, half a round trip per frame and directional transfer time,
rounded up once to whole nanoseconds.

## Fixture provenance and testing

The six case directories under `public/evidence` contain only the reports,
manifests and measurements from the M4.1 validation bundle associated with
Scribe `7c3220e`. No private receipts are bundled. Preserve the exact file
bytes. Line-ending changes invalidate hashes. These files will be publicly
readable if this build is deployed.

Run `npm run verify` after installing dependencies in the repo root and
`mcp-server`. The frontend tests include every linked example, precision
boundaries, malformed data, identity and digest mismatches and hypothetical
projections. Run `npm test -- src/__tests__/evidence.test.ts` for just the reader.
