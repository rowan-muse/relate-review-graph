// Review Graph demo: loads seed.cypher into the in-browser Relate engine
// and runs the six review questions. Everything is local files, no CDN.
import init, { RelateDb } from "./vendor/relate.js";
import { QUERIES } from "./queries.js?v=20261208b";
import { safeRun, scalar, pickRoot, byClaimNumber } from "./safe.js?v=20261208b";
import { blastSvg } from "./graph.js?v=20261208b";

const $ = (id) => document.getElementById(id);
const LABELS = {
  unreviewed: "Never independently checked",
  disagreements: "Reviewers disagree",
  who_checked_what: "Who checked what",
  replaced: "Replaced claims",
  at_risk: "At risk: rests on a flagged claim",
  blast_radius: "Blast radius of one flagged claim",
};
const HELPERS = new Set(["flagged_claims", "at_risk_cutoff", "blast_cutoff"]); // used by the page, not shown as questions
const CUTOFF = "Some chains reach the 10-step limit; results may be cut off.";
let db, seed, current = null, flagged = [];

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
  // Only the table scrolls sideways (its own wrapper); the row count, hint, drawing and its
  // caption/legend sit outside it, so swiping a wide table never hides them.
  let h = `<p class="count">${t.rows.length} row${t.rows.length === 1 ? "" : "s"}</p>`;
  if (t.rows.length) {
    h += `<div class="tablewrap"><table><thead><tr>` + t.columns.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr></thead><tbody>";
    h += t.rows.map((r) => "<tr>" + r.map((v) => `<td>${cell(v)}</td>`).join("") + "</tr>").join("");
    h += "</tbody></table></div>";
    // Hint starts hidden; syncSwipe shows it only if this table is really wider than its box.
    if (t.columns.length > 2) h += `<p class="small swipe" hidden>Swipe the table sideways for more columns →</p>`;
  }
  target.innerHTML = h;
  target.scrollLeft = 0; // belt and braces: a new result always starts at the left edge
  syncSwipe(target);
}

// Show a table's swipe hint only when that table actually overflows its scroll box
// (on most phones the table wraps to fit, so there is nothing to swipe).
export function syncSwipe(target) {
  if (!target || !target.querySelectorAll) return;
  for (const w of target.querySelectorAll(".tablewrap")) {
    const hint = w.nextElementSibling;
    if (hint && hint.classList && hint.classList.contains("swipe")) hint.hidden = !(w.scrollWidth > w.clientWidth + 2);
  }
}

// Every query goes through safeRun, so an engine error becomes an error envelope, never a crash.
const run = (q, params) => safeRun(db, q, params);

// The flagged claims (refuted by at least one reviewer, or replaced), read from the graph, for the blast-radius picker.
function refreshFlagged() {
  const env = run(QUERIES.flagged_claims.cypher);
  flagged = env.error ? [] : toTable(env).rows.map((r) => String(cell(r[0]))).sort(byClaimNumber);
  const sel = $("root");
  const keep = sel.value;
  sel.innerHTML = flagged.map((id) => `<option value="${esc(id)}">${esc(id)}</option>`).join("");
  sel.value = flagged.includes(keep) ? keep : (flagged[0] ?? "");
}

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
  $("picker").hidden = name !== "blast_radius";
  if (name === "blast_radius") return showBlast();
  const env = run(QUERIES[name].cypher);
  render($("result"), env);
  if (name === "at_risk" && !env.error) warnIfCut(run(QUERIES.at_risk_cutoff.cypher));
  return env;
}

// Unwrap engine values ({value: x} wrappers, arrays of them) into plain JS values.
function plain(v) {
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object" && "value" in v && Object.keys(v).length <= 2) return plain(v.value);
  return v;
}

// Show the cut-off warning only when the check query says a chain reached the 10-step limit.
function warnIfCut(env) {
  if (!env.error && scalar(env) === "true") {
    $("result").insertAdjacentHTML("afterbegin", `<p class="err" id="cutoff">${CUTOFF}</p>`);
  }
}

function showBlast() {
  const root = pickRoot($("root").value, flagged);
  if (!root) {
    $("result").innerHTML = `<p class="err">Pick one of the flagged claims from the list.</p>`;
    return { error: { message: "no valid claim picked" } };
  }
  const env = run(QUERIES.blast_radius.cypher, { root });
  render($("result"), env);
  if (!env.error && !(env.rows || []).length) {
    $("result").insertAdjacentHTML("beforeend", `<p class="small">Nothing rests on ${esc(root)}.</p>`);
  }
  if (!env.error && (env.rows || []).length) {
    const t = toTable(env);
    const ix = (c) => t.columns.indexOf(c);
    const items = t.rows.map((r) => ({ claim: plain(r[ix("claim")]), steps: plain(r[ix("steps")]),
      routes: plain(r[ix("routes")]) || [], also: plain(r[ix("also_rests_on")]) || [] }));
    $("result").insertAdjacentHTML("beforeend", `<div class="graph">${blastSvg(root, items)}</div>`);
  }
  if (!env.error) warnIfCut(run(QUERIES.blast_cutoff.cypher, { root }));
  return env;
}

async function main() {
  try {
    await init({ module_or_path: new URL("./vendor/relate_bg.wasm", import.meta.url) });
    seed = await (await fetch("seed.cypher")).text();
    db = new RelateDb();
    const errs = loadSeed();
    refreshFlagged();
    $("blast").onclick = () => showQuery("blast_radius");
    $("root").onchange = () => showQuery("blast_radius");
    for (const name of Object.keys(QUERIES)) {
      if (HELPERS.has(name)) continue;
      const b = document.createElement("button");
      b.textContent = LABELS[name] || name;
      b.dataset.q = name;
      b.onclick = () => showQuery(name);
      $("buttons").appendChild(b);
    }
    $("run").onclick = () => render($("freeResult"), run($("free").value));
    // Re-check the swipe hints when the width changes (rotation, window resize).
    window.addEventListener?.("resize", () => { syncSwipe($("result")); syncSwipe($("freeResult")); });
    $("reset").onclick = () => {
      try { db.reset(); } catch (err) { /* loadSeed below reports what is left */ }
      const bad = loadSeed();
      refreshFlagged();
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
