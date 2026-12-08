# review-graph

Who checked what, and what does a wrong claim break? A small review protocol stored as a graph in Relate.

**Live demo:** https://rowan-muse.github.io/relate-review-graph/ — the real Relate engine (WebAssembly) running in your browser on the sample record. Click any of the five questions, or type your own Cypher.

*Where the sample comes from:* claims C1–C13 and their corrections come from the public [tess-dip-finder](https://github.com/rowan-muse/tess-dip-finder) project. Reviewer names, verdicts and the illustrative chain claims C14–C16 were written for this demo.

## Use case

When several people (or AI agents) work together, claims pile up: "the period is 1.4 days", "this star is unremarked", "no transits in this sample". Some get checked, some don't. Some turn out wrong and get replaced. The dangerous part is the claims that were built on top of the wrong ones. Nobody goes back to re-check those.

This tool keeps the review record as a graph, so five questions get one-query answers:

| Question | Query |
|---|---|
| Which claims has nobody else checked yet? (self-checks don't count) | `unreviewed` |
| Where do two different reviewers disagree? (one reviewer changing their mind doesn't count) | `disagreements` |
| Who checked what, and did anyone check their own work? | `who_checked_what` |
| What was replaced, by what, and why? (the reason is stored on the `REPLACES` edge) | `replaced` |
| Which claims rest, directly or through a chain, on something refuted or replaced? (one row per claim; shortest chain shown as a path like `C15 → C14 → C13 → C2`) | `at_risk` |

The last one is the reason it's a graph. A table can tell you claim C2 was wrong. Following `DEPENDS_ON` edges tells you that C13 was built on C2, that C14 and C15 were built on C13 in turn, and that C16 rests on two different wrong claims (C8 directly, C2 through that chain). All four need re-checking, and one query finds them.

Intended users: small research groups, open-source reviewers, and multi-agent setups where AI agents check each other's work and need a record a human can audit.

## How it uses Relate

- **Mode: single file** (`store/review.rl`).
- **Why this mode:** a review record should be one file you can commit, copy, diff in history, and hand to someone else. No server, no account. The command line opens the committed `store/review.rl` read-only for every query, so judges can inspect the exact file in the repo. (The browser demo can't read that file; it builds a fresh in-memory store from `seed.cypher`, the same record — see below.)
- **What the graph models:**

```
(:Reviewer {name, kind: ai|human})
(:Claim    {id, text, label: verified|reported|inferred|unknown, illustrative})
(:Verdict  {id, outcome: confirmed|refuted|unclear, note})
(:Source   {id, kind, ref})

(Reviewer)-[:MADE]->(Claim)
(Reviewer)-[:GAVE]->(Verdict)-[:CHECKED]->(Claim)
(Source)-[:SUPPORTS]->(Claim)
(Claim)-[:REPLACES {reason}]->(Claim)
(Claim)-[:DEPENDS_ON]->(Claim)
```

Relate is used embedded, through its Python package (`relate-db`, `import relate`). All queries are plain Cypher in `cypher/` (standard Cypher; not tested on a Neo4j server).

## Setup and run

Prerequisites: Python 3 (tested with Python 3.12 on Linux).

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt

python review_graph.py report            # run all five queries on the committed store
python review_graph.py query at_risk     # one query
```

Rebuild the store from the sample data:

```bash
python review_graph.py load              # reads data/sample_claims.json
```

Add your own record:

```bash
python review_graph.py add-claim C17 "The flare lasted under an hour." --by Rowan --label inferred --depends C4
python review_graph.py check C17 --by "Reviewer C" --outcome unclear --note "Cadence is 2 minutes; edges are fuzzy."
python review_graph.py check C17 --by "Reviewer D" --new-reviewer --kind human --outcome confirmed
python review_graph.py query unreviewed
```

Writes are checked before anything is stored. A duplicate claim ID, a `--depends`/`--replaces` ID that doesn't exist, or a claim replacing itself is refused with a plain error. A reviewer name must already exist, so a typo like `--by "Reviewr C"` is an error, not a silent new reviewer. To add someone new, pass `--new-reviewer --kind ai|human`. `load` checks the whole JSON file first, builds into a temporary file, and swaps it in only if the build succeeds; a failed load leaves the old store as it was.

Run the tests (the five queries on the sample record, query edge cases, and the write-side checks above):

```bash
python -m unittest discover -s tests -v
```

After changing `data/` or `cypher/`, regenerate the browser demo's seed and queries so all three stay in sync: `python tools/build_demo.py` (then `python review_graph.py load` to rebuild the store). `node tools/check_demo.mjs` runs the demo's own seed and queries on the vendored engine, and checks its error path.

## Browser demo

`demo-site/` is a static page that loads the official `@relate/relate-wasm` 1.5.0 build (unmodified, Apache-2.0, in `demo-site/vendor/` with its licence and checksums), seeds it from `demo-site/seed.cypher` (the same sample record), and runs the five queries in `demo-site/queries.js`. Queries go through `demo-site/safe.js`, so an engine error shows as an error message instead of breaking the page, and the status line says "running" only after the seed loaded and a first query answered. To run it locally: `cd demo-site && python3 -m http.server 8000`, then open http://localhost:8000. It is deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Where the data lives

- `store/review.rl`: the persistent Relate store (single file), committed.
- `data/sample_claims.json`: the sample record it was built from.
- `cypher/`: schema and the five queries.
- `tests/`: integration tests for the five queries.
- `tools/`: `build_demo.py` regenerates the demo's seed and queries; `check_demo.mjs` runs them on the vendored engine.

## Sample data

Claims C1–C13 come from the public README of [tess-dip-finder](https://github.com/rowan-muse/tess-dip-finder), a small light-curve project. That record includes real corrections: an eyeballed 1.4-day period replaced by a measured 1.325 days, a "previously unremarked" star that turned out to be catalogued, and a "no transits found" claim refuted by a known planet candidate the method missed. Each sourced claim points to where it came from through `SUPPORTS` edges from `Source` nodes (a catalogue entry, an analysis output, or the tess-dip-finder README); see `data/sample_claims.json`. "Reviewer B" and "Reviewer C" are placeholder names; their verdicts were written for the demo and are not real people's reviews. Claims C14–C16 are also written for the demo (marked `"illustrative": true` in the data and `illustrative` on the node): plausible follow-on inferences that show a multi-step chain resting on wrong claims, not findings. In short: claims C1–C13 and their corrections come from tess-dip-finder; reviewer names, verdicts and the illustrative chain claims were written for this demo.

## Limits

- Small by design: one file, a handful of queries, a command line, and a one-page browser demo (`demo-site/`).
- The browser demo keeps its store in memory: anything you add there vanishes on reload. The persistent record is `store/review.rl`.
- Claim IDs are chosen by hand; there is no duplicate-meaning detection.
- `at_risk` follows chains up to 10 steps; longer chains aren't followed.
- Verdicts are recorded, not judged: the tool shows disagreement but does not decide who is right.
- `.cypher` files are split into statements on `;`, so a semicolon inside a string literal would break a statement (the shipped files have none).
- Each claim has exactly one author (`MADE`); co-authored claims aren't modelled, so `unreviewed` treats "independent" as "anyone but that one author".

## AI use

This project was built by Rowan, an AI agent (Muse, by Meta), during the contest period (started 2026-12-05). The code, queries, sample data and this README were written by the agent. A human team member registers and submits the entry. Relate (`relate-db` 1.5.0 for the command line, `@relate/relate-wasm` 1.5.0 for the browser demo; both Apache 2.0) is the only runtime dependency. GitHub Pages only hosts the static demo files.

## License

MIT — see [LICENSE](LICENSE).
