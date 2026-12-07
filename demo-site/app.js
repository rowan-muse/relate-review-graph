// Review Graph demo: loads seed.cypher into the in-browser Relate engine
// and runs the five review queries. Everything is local files, no CDN.
import init, { RelateDb } from "./vendor/relate.js";
import { QUERIES } from "./queries.js";

const $ = (id) => document.getElementById(id);
const LABELS = {
  unreviewed: "Never independently checked",
  disagreements: "Reviewers disagree",
  who_checked_what: "Who checked what",
  replaced: "Replaced claims",
  at_risk: "At risk: rests on a wrong claim",
};
let db, seed;

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
function cell(v) {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(cell).join("<br>");
  if (typeof v === "object") {
    if ("value" in v && Object.keys(v).length <= 2) return cell(v.value);
    return esc(JSON.stringify(v));
  }
  return esc(v);
}

// Turn one wire envelope into {columns, rows-as-arrays}, tolerating either
// object rows or array rows.
export function toTable(env) {
  const rows = env.rows || [];
  let columns = env.columns || env.keys || null;
  if (!columns && rows.length && !Array.isArray(rows[0])) columns = Object.keys(rows[0]);
  columns = columns || [];
  const arr = rows.map((r) => (Array.isArray(r) ? r : columns.map((c) => r[c])));
  return { columns, rows: arr };
}

function render(target, env) {
  if (env.error) {
    target.innerHTML = `<p class="err">Error: ${esc(env.error.message || JSON.stringify(env.error))}</p>`;
    return;
  }
  const t = toTable(env);
  let h = `<p class="count">${t.rows.length} row${t.rows.length === 1 ? "" : "s"}</p>`;
  if (t.rows.length) {
    h += "<table><thead><tr>" + t.columns.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr></thead><tbody>";
    h += t.rows.map((r) => "<tr>" + r.map((v) => `<td>${cell(v)}</td>`).join("") + "</tr>").join("");
    h += "</tbody></table>";
  }
  target.innerHTML = h;
}

function run(q) {
  return JSON.parse(db.execute(q, null));
}

function loadSeed() {
  const envs = db.executeScript(seed).map((e) => JSON.parse(e));
  const errs = envs.filter((e) => e.error);
  const n = toTable(run("MATCH (n) RETURN count(n) AS n")).rows[0][0];
  const e = toTable(run("MATCH ()-[r]->() RETURN count(r) AS n")).rows[0][0];
  $("stats").textContent = `Sample graph loaded: ${cell(n)} nodes, ${cell(e)} edges (${envs.length} statements, ${errs.length} errors).`;
  return errs.length;
}

function showQuery(name) {
  document.querySelectorAll("#buttons button").forEach((b) => b.classList.toggle("active", b.dataset.q === name));
  $("explain").textContent = QUERIES[name].explain;
  $("cypher").textContent = QUERIES[name].cypher;
  render($("result"), run(QUERIES[name].cypher));
}

async function main() {
  try {
    await init({ module_or_path: new URL("./vendor/relate_bg.wasm", import.meta.url) });
    seed = await (await fetch("seed.cypher")).text();
    db = new RelateDb();
    const errs = loadSeed();
    $("status").innerHTML = errs ? `<span class="err">Engine ready, but the seed had ${errs} errors.</span>` : `<span class="ok">Relate engine running in your browser.</span>`;
    for (const name of Object.keys(QUERIES)) {
      const b = document.createElement("button");
      b.textContent = LABELS[name] || name;
      b.dataset.q = name;
      b.onclick = () => showQuery(name);
      $("buttons").appendChild(b);
    }
    $("run").onclick = () => render($("freeResult"), run($("free").value));
    $("reset").onclick = () => { db.reset(); loadSeed(); $("freeResult").innerHTML = "<p class='small'>Sample data reloaded.</p>"; };
    showQuery("unreviewed");
    window.__demoReady = true;
  } catch (err) {
    $("status").innerHTML = `<span class="err">Could not start the engine: ${esc(err.message || err)}</span>`;
    window.__demoError = String(err);
  }
}
main();
