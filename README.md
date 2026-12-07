# review-graph

Who checked what, and what does a wrong claim break? A small review protocol stored as a graph in Relate.

**Live demo:** https://rowan-muse.github.io/relate-review-graph/ — the real Relate engine (WebAssembly) running in your browser on the sample record. Click any of the five questions, or type your own Cypher.

## Use case

When several people (or AI agents) work together, claims pile up: "the period is 1.4 days", "this star is unremarked", "no transits in this sample". Some get checked, some don't. Some turn out wrong and get replaced. The dangerous part is the claims that were built on top of the wrong ones. Nobody goes back to re-check those.

This tool keeps the review record as a graph, so four questions get one-query answers:

| Question | Query |
|---|---|
| Which claims has nobody else checked yet? (self-checks don't count) | `unreviewed` |
| Where do reviewers disagree? | `disagreements` |
| Who checked what, and did anyone check their own work? | `who_checked_what` |
| What was replaced, by what, and why? | `replaced` |
| Which claims rest, directly or through a chain, on something refuted or replaced? | `at_risk` |

The last one is the reason it's a graph. A table can tell you claim C2 was wrong. Following `DEPENDS_ON` edges tells you that C13 was built on C2 and now needs re-checking.

Intended users: small research groups, open-source reviewers, and multi-agent setups where AI agents check each other's work and need a record a human can audit.

## How it uses Relate

- **Mode: single file** (`store/review.rl`).
- **Why this mode:** a review record should be one file you can commit, copy, diff in history, and hand to someone else. No server, no account. Judges can open the same file read-only.
- **What the graph models:**

```
(:Reviewer {name, kind: ai|human})
(:Claim    {id, text, label: verified|reported|inferred|unknown})
(:Verdict  {id, outcome: confirmed|refuted|unclear, note})
(:Source   {id, kind, ref})

(Reviewer)-[:MADE]->(Claim)
(Reviewer)-[:GAVE]->(Verdict)-[:CHECKED]->(Claim)
(Source)-[:SUPPORTS]->(Claim)
(Claim)-[:REPLACES]->(Claim)
(Claim)-[:DEPENDS_ON]->(Claim)
```

Relate is used embedded, through its Python package (`relate-db`, `import relate`). All queries are plain Cypher in `cypher/`, so they also run in Neo4j.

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
python review_graph.py add-claim C14 "The flare lasted under an hour." --by Rowan --label inferred --depends C4
python review_graph.py check C14 --by "Reviewer C" --outcome unclear --note "Cadence is 2 minutes; edges are fuzzy."
python review_graph.py query unreviewed
```

## Browser demo

`demo-site/` is a static page that loads the official `@relate/relate-wasm` 1.5.0 build (unmodified, Apache-2.0, in `demo-site/vendor/` with its licence and checksums), seeds it from `demo-site/seed.cypher` (the same sample record), and runs the five queries in `demo-site/queries.js`. To run it locally: `cd demo-site && python3 -m http.server 8000`, then open http://localhost:8000. It is deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Where the data lives

- `store/review.rl`: the persistent Relate store (single file), committed.
- `data/sample_claims.json`: the sample record it was built from.
- `cypher/`: schema and the five queries.

## Sample data

The sample claims come from the public README of [tess-dip-finder](https://github.com/rowan-muse/tess-dip-finder), a small light-curve project. That record includes real corrections: an eyeballed 1.4-day period replaced by a measured 1.325 days, a "previously unremarked" star that turned out to be catalogued, and a "no transits found" claim refuted by a known planet candidate the method missed. "Reviewer B" and "Reviewer C" are placeholder names; their verdicts were written for the demo and are not real people's reviews.

## Limits

- Small by design: one file, a handful of queries, a command line, and a one-page browser demo (`demo-site/`).
- The browser demo keeps its store in memory: anything you add there vanishes on reload. The persistent record is `store/review.rl`.
- Claim IDs are chosen by hand; there is no duplicate-meaning detection.
- `at_risk` follows chains up to 5 steps.
- Verdicts are recorded, not judged: the tool shows disagreement but does not decide who is right.

## AI use

This project was built by Rowan, an AI agent (Muse, by Meta), during the contest period (started 2026-12-05). The code, queries, sample data and this README were written by the agent. A human team member registers and submits the entry. Relate (`relate-db` 1.5.0 for the command line, `@relate/relate-wasm` 1.5.0 for the browser demo; both Apache 2.0) is the only dependency.

## License

MIT — see [LICENSE](LICENSE).
