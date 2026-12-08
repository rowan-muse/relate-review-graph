// Review Graph demo: loads seed.cypher into the in-browser Relate engine
// and runs the five review queries. Everything is local files, no CDN.
import init, { RelateDb } from "./vendor/relate.js";
import { QUERIES } from "./queries.js";
import { safeRun, scalar } from "./safe.js";

const $ = (id) => document.getElementById(id);
const LABELS = {
  unreviewed: "Never independently checked",
  disagreements: "Reviewers disagree",
  who_checked_what: "Who checked what",
  replaced: "Replaced claims",
  at_risk: "At risk: rests on a wrong claim",
};
let db, seed, current = null;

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

// Every query goes through safeRun, so an engine error becomes an error envelope, never a crash.
const run = (q) => safeRun(db, q);

// Load the sample record and refresh the stats line. Returns the number of failed seed statements.
function loadSeed() {
  let envs;
  try {
    envs = db.executeScript(seed).map((e) => JSON.parse(e));
  } catch (err) {
    envs = [{ error: { message: String(err.message || err) } }];
  }
  const errs = envs.filter((e) => e.error).length;
  const n = scalar(run("MATCH (n) RETURN count(n) AS n"));
  const e = scalar(run("MATCH ()-[r]->() RETURN count(r) AS n"));
  $("stats").textContent = `Sample graph loaded: ${n} nodes, ${e} edges (${envs.length} statements, ${errs} errors).`;
  return errs;
}

function showQuery(name) {
  current = name;
  document.querySelectorAll("#buttons button").forEach((b) => b.classList.toggle("active", b.dataset.q === name));
  $("explain").textContent = QUERIES[name].explain;
  $("cypher").textContent = QUERIES[name].cypher;
  const env = run(QUERIES[name].cypher);
  render($("result"), env);
  return env;
}

async function main() {
  try {
    await init({ module_or_path: new URL("./vendor/relate_bg.wasm", import.meta.url) });
    seed = await (await fetch("seed.cypher")).text();
    db = new RelateDb();
    const errs = loadSeed();
    for (const name of Object.keys(QUERIES)) {
      const b = document.createElement("button");
      b.textContent = LABELS[name] || name;
      b.dataset.q = name;
      b.onclick = () => showQuery(name);
      $("buttons").appendChild(b);
    }
    $("run").onclick = () => render($("freeResult"), run($("free").value));
    $("reset").onclick = () => {
      try { db.reset(); } catch (err) { /* loadSeed below reports what is left */ }
      const bad = loadSeed();
      $("freeResult").innerHTML = bad
        ? `<p class="err">Sample data reloaded, but ${bad} seed statement${bad === 1 ? "" : "s"} failed.</p>`
        : "<p class='small'>Sample data reloaded.</p>";
      if (current) showQuery(current);
    };
    // Only claim the engine is running once the seed loaded and a first real query answered.
    const first = showQuery("unreviewed");
    if (errs) {
      $("status").innerHTML = `<span class="err">Engine started, but ${errs} seed statement${errs === 1 ? "" : "s"} failed.</span>`;
    } else if (first.error) {
      $("status").innerHTML = `<span class="err">Engine started, but the first query failed: ${esc(first.error.message || JSON.stringify(first.error))}</span>`;
    } else {
      $("status").innerHTML = `<span class="ok">Relate engine running in your browser.</span>`;
    }
    window.__demoReady = !errs && !first.error;
  } catch (err) {
    $("status").innerHTML = `<span class="err">Could not start the engine: ${esc(err.message || err)}</span>`;
    window.__demoError = String(err);
  }
}
main();
