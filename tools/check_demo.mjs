// Node check of the browser demo: real vendored Relate engine + the page's own seed and queries.
// Usage: node tools/check_demo.mjs [dir]   (dir defaults to demo-site; pass a folder of downloaded live files)
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2] || "demo-site");
const { initSync, RelateDb } = await import(pathToFileURL(path.join(dir, "vendor/relate.js")).href);
const { QUERIES } = await import(pathToFileURL(path.join(dir, "queries.js")).href);
initSync({ module: fs.readFileSync(path.join(dir, "vendor/relate_bg.wasm")) });
const db = new RelateDb();
const envs = db.executeScript(fs.readFileSync(path.join(dir, "seed.cypher"), "utf8")).map((e) => JSON.parse(e));
const errs = envs.filter((j) => j.error);
for (const j of errs) console.log("SEED ERROR:", JSON.stringify(j.error).slice(0, 300));
const one = (q) => Object.values(JSON.parse(db.execute(q, null)).rows[0])[0];
console.log(`statements ${envs.length}, errors ${errs.length}, nodes ${one("MATCH (n) RETURN count(n) AS n")}, edges ${one("MATCH ()-[r]->() RETURN count(r) AS n")}`);
let bad = errs.length;
for (const [name, { cypher }] of Object.entries(QUERIES)) {
  const res = JSON.parse(db.execute(cypher, null));
  if (res.error) { bad++; console.log(name, "ERROR", JSON.stringify(res.error).slice(0, 300)); continue; }
  const ids = res.rows.map((r) => r.claim ?? r.old_claim).join(",");
  console.log(`${name}: ${res.rows.length} rows  [${ids}]`);
  if (name === "replaced") for (const r of res.rows) console.log("   reason:", r.reason);
  if (name === "at_risk") for (const r of res.rows) console.log("   ", r.claim, "rests on", r.rests_on, "chain", JSON.stringify(r.chain));
}
process.exit(bad ? 1 : 0);
