// Node check of the browser demo: real vendored Relate engine + the page's own seed and queries.
// Usage: node tools/check_demo.mjs [dir]   (dir defaults to demo-site; pass a folder of downloaded live files)
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2] || "demo-site");
const { initSync, RelateDb } = await import(pathToFileURL(path.join(dir, "vendor/relate.js")).href);
const { QUERIES } = await import(pathToFileURL(path.join(dir, "queries.js")).href);
const { safeRun, scalar, pickRoot, byClaimNumber } = await import(pathToFileURL(path.join(dir, "safe.js")).href);
initSync({ module: fs.readFileSync(path.join(dir, "vendor/relate_bg.wasm")) });
const db = new RelateDb();
const envs = db.executeScript(fs.readFileSync(path.join(dir, "seed.cypher"), "utf8")).map((e) => JSON.parse(e));
const errs = envs.filter((j) => j.error);
for (const j of errs) console.log("SEED ERROR:", JSON.stringify(j.error).slice(0, 300));
const one = (q) => Object.values(JSON.parse(db.execute(q, null)).rows[0])[0];
console.log(`statements ${envs.length}, errors ${errs.length}, nodes ${one("MATCH (n) RETURN count(n) AS n")}, edges ${one("MATCH ()-[r]->() RETURN count(r) AS n")}`);
let bad = errs.length;
for (const [name, { cypher }] of Object.entries(QUERIES)) {
  if (["blast_radius", "flagged_claims", "at_risk_cutoff", "blast_cutoff"].includes(name)) continue;
  const res = JSON.parse(db.execute(cypher, null));
  if (res.error) { bad++; console.log(name, "ERROR", JSON.stringify(res.error).slice(0, 300)); continue; }
  const ids = res.rows.map((r) => r.claim ?? r.old_claim).join(",");
  console.log(`${name}: ${res.rows.length} rows  [${ids}]`);
  if (name === "replaced") for (const r of res.rows) console.log("   reason:", r.reason);
  if (name === "at_risk") for (const r of res.rows) console.log("   ", r.claim, "rests on", r.rests_on, "all", JSON.stringify(r.all_rests_on), "chain", JSON.stringify(r.chain), "all_chains", JSON.stringify(r.all_chains));
}
// Blast radius, as the page runs it: flagged claims read from the graph, then one query per pick, with a parameter.
const wrongEnv = safeRun(db, QUERIES.flagged_claims.cypher);
if (wrongEnv.error) { bad++; console.log("flagged_claims ERROR", JSON.stringify(wrongEnv.error)); }
const wrong = (wrongEnv.rows || []).map((r) => String(r.id)).sort(byClaimNumber);
console.log(`flagged_claims: ${wrong.join(",")}`);
const cut = (env) => (env.error ? "ERROR" : String(scalar(env)));
const arCut = cut(safeRun(db, QUERIES.at_risk_cutoff.cypher));
console.log(`at_risk cut-off on sample: ${arCut}`);
if (arCut !== "false") bad++;
for (const id of wrong) {
  const root = pickRoot(id, wrong);
  const res = safeRun(db, QUERIES.blast_radius.cypher, { root });
  if (res.error) { bad++; console.log("blast_radius", id, "ERROR", JSON.stringify(res.error)); continue; }
  console.log(`blast_radius ${id}: ${res.rows.length} rows`);
  const bc = cut(safeRun(db, QUERIES.blast_cutoff.cypher, { root }));
  if (bc !== "false") { bad++; console.log("   blast cut-off unexpectedly", bc); }
  for (const r of res.rows) console.log("   ", r.claim, "steps", r.steps, "routes", r.route_count, JSON.stringify(r.routes), "also", JSON.stringify(r.also_rests_on));
}
// The picker refuses anything that is not a flagged claim ID.
const junk = ["C3", "C2' OR 1=1", "x", "", null, "C99"].map((j) => pickRoot(j, wrong));
const pickerOk = junk.every((j) => j === null) && pickRoot("C2", wrong) === "C2";
console.log(`picker refuses junk: ${pickerOk ? "ok" : "FAILED"}`);
if (!pickerOk) bad++;
// The page's error path: a bad query or a throwing engine must give an error envelope, not a crash.
const badQuery = safeRun(db, "THIS IS NOT CYPHER");
const thrown = safeRun({ execute() { throw new Error("boom"); } }, "MATCH (n) RETURN n");
const errorPathOk = Boolean(badQuery.error) && thrown.error?.message === "boom" && scalar(thrown) === "?"
  && scalar(safeRun(db, "MATCH (n) RETURN count(n) AS n")) === String(one("MATCH (n) RETURN count(n) AS n"));
console.log(`error path: bad query -> ${badQuery.error ? "error envelope" : "NO ERROR"}; thrown -> ${thrown.error?.message}; ${errorPathOk ? "ok" : "FAILED"}`);
if (!errorPathOk) bad++;
// Cut-off warning: hang a chain off C16 so claims sit 11+ steps from C2; both checks must now fire.
const longChain = "MATCH (c:Claim {id: 'C16'}) CREATE (c)<-[:DEPENDS_ON]-(:Claim {id: 'C201'})<-[:DEPENDS_ON]-(:Claim {id: 'C202'})"
  + "<-[:DEPENDS_ON]-(:Claim {id: 'C203'})<-[:DEPENDS_ON]-(:Claim {id: 'C204'})<-[:DEPENDS_ON]-(:Claim {id: 'C205'})"
  + "<-[:DEPENDS_ON]-(:Claim {id: 'C206'})<-[:DEPENDS_ON]-(:Claim {id: 'C207'})<-[:DEPENDS_ON]-(:Claim {id: 'C208'})";
const w = safeRun(db, longChain);
const ar2 = cut(safeRun(db, QUERIES.at_risk_cutoff.cypher)), bl2 = cut(safeRun(db, QUERIES.blast_cutoff.cypher, { root: "C2" }));
const cutOk = !w.error && ar2 === "true" && bl2 === "true";
console.log(`cut-off with a 12-step chain: at_risk ${ar2}, blast C2 ${bl2}; ${cutOk ? "ok" : "FAILED"}`);
if (!cutOk) bad++;
process.exit(bad ? 1 : 0);
