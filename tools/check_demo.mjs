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
  if (name === "blast_radius" || name === "wrong_claims") continue;
  const res = JSON.parse(db.execute(cypher, null));
  if (res.error) { bad++; console.log(name, "ERROR", JSON.stringify(res.error).slice(0, 300)); continue; }
  const ids = res.rows.map((r) => r.claim ?? r.old_claim).join(",");
  console.log(`${name}: ${res.rows.length} rows  [${ids}]`);
  if (name === "replaced") for (const r of res.rows) console.log("   reason:", r.reason);
  if (name === "at_risk") for (const r of res.rows) console.log("   ", r.claim, "rests on", r.rests_on, "all", JSON.stringify(r.all_rests_on), "chain", JSON.stringify(r.chain), "all_chains", JSON.stringify(r.all_chains));
}
// Blast radius, as the page runs it: wrong claims read from the graph, then one query per pick, with a parameter.
const wrongEnv = safeRun(db, QUERIES.wrong_claims.cypher);
if (wrongEnv.error) { bad++; console.log("wrong_claims ERROR", JSON.stringify(wrongEnv.error)); }
const wrong = (wrongEnv.rows || []).map((r) => String(r.id)).sort(byClaimNumber);
console.log(`wrong_claims: ${wrong.join(",")}`);
for (const id of wrong) {
  const root = pickRoot(id, wrong);
  const res = safeRun(db, QUERIES.blast_radius.cypher, { root });
  if (res.error) { bad++; console.log("blast_radius", id, "ERROR", JSON.stringify(res.error)); continue; }
  console.log(`blast_radius ${id}: ${res.rows.length} rows`);
  for (const r of res.rows) console.log("   ", r.claim, "steps", r.steps, "routes", r.route_count, JSON.stringify(r.routes), "also", JSON.stringify(r.also_rests_on));
}
// The picker refuses anything that is not a wrong claim ID.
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
process.exit(bad ? 1 : 0);
