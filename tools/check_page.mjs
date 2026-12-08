// Stand-in-page check: runs the page's own app.js against the real engine with a tiny fake DOM.
// Usage: node tools/check_page.mjs [dir]   (dir defaults to demo-site)
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const dir = path.resolve(process.argv[2] || "demo-site");
globalThis.fetch = async (u) => { const p = u instanceof URL ? fileURLToPath(u) : path.join(dir, String(u));
  return new Response(fs.readFileSync(p), { headers: { "content-type": p.endsWith(".wasm") ? "application/wasm" : "text/plain" } }); };
const els = {};
const mk = (id) => (els[id] ??= { id, innerHTML: "", textContent: "", value: "", hidden: false, children: [], classList: { toggle() {} },
  appendChild(c) { this.children.push(c); }, insertAdjacentHTML(w, h) { this.innerHTML = w === "afterbegin" ? h + this.innerHTML : this.innerHTML + h; } });
globalThis.document = { getElementById: mk, createElement: () => ({ dataset: {}, classList: { toggle() {} } }),
  querySelectorAll: () => els.buttons ? els.buttons.children : [] };
globalThis.window = globalThis;
const listeners = {}; globalThis.addEventListener = (t, f) => { listeners[t] = f; };
mk("free").value = "MATCH (c:Claim) RETURN count(c) AS n";
await import(pathToFileURL(path.join(dir, "app.js")).href);
for (let i = 0; i < 50 && !window.__demoReady && !window.__demoError; i++) await new Promise(r => setTimeout(r, 100));
console.log("status:", els.status.innerHTML.replace(/<[^>]+>/g, ""));
console.log("stats:", els.stats.textContent);
console.log("buttons:", els.buttons.children.map(b => b.textContent).join(" | "));
console.log("picker options:", els.root.innerHTML.replace(/<[^>]+>/g, " ").trim().split(/\s+/).join(","), "hidden:", els.picker.hidden);
const rows = (h) => (h.match(/<tr>/g) || []).length - 1;
for (const b of els.buttons.children) { b.onclick(); console.log(" ", b.dataset.q, "->", els.result.innerHTML.match(/class="count">([^<]+)/)?.[1], "picker hidden:", els.picker.hidden); }
for (const id of ["C2","C5","C8","C12"]) { els.root.value = id; els.root.onchange();
  console.log("  blast", id, "->", els.result.innerHTML.match(/class="count">([^<]+)/)?.[1], els.result.innerHTML.includes("Nothing rests on") ? "(nothing rests note)" : ""); }
els.root.value = "C3"; els.blast.onclick(); console.log("  blast C3 ->", els.result.innerHTML.replace(/<[^>]+>/g, ""));
els.root.value = "C8"; els.blast.onclick(); console.log("  C8 html has C2 in also:", /C16 → C8/.test(els.result.innerHTML), /<td>C2<\/td>/.test(els.result.innerHTML));
// Checks with an exit code: labels, the drawing for C2, no warning on the sample, a warning with a 12-step chain.
let bad = 0; const ok = (cond, msg) => { console.log(`  ${cond ? "ok" : "FAILED"}: ${msg}`); if (!cond) bad++; };
const labels = els.buttons.children.map(b => b.textContent);
ok(labels.length === 6 && labels.includes("Blast radius of one flagged claim") && labels.includes("At risk: rests on a flagged claim"), "six buttons with flagged-claim labels");
ok(!labels.some(l => /wrong/i.test(l)), "no button says wrong");
els.root.value = "C2"; els.blast.onclick();
const svg = (els.result.innerHTML.match(/<svg[\s\S]*<\/svg>/) || [""])[0];
const nodes = [...svg.matchAll(/class="node[^"]*" data-id="(C\d+)"/g)].map(m => m[1]).sort();
ok(JSON.stringify(nodes) === JSON.stringify(["C13","C14","C15","C16","C2","C8"]), `C2 drawing nodes ${nodes.join(",")}`);
ok(/class="node root" data-id="C2"/.test(svg), "C2 drawn as the chosen flagged claim");
ok(/class="node[^"]*converge[^"]*" data-id="C16"/.test(svg), "C16 drawn as converging (two outgoing links)");
ok(/class="edge also" data-from="C16" data-to="C8"/.test(svg) && svg.includes("also rests on"), "dashed C16 → C8 'also rests on' link");
const edges = [...svg.matchAll(/class="edge" data-from="(C\d+)" data-to="(C\d+)"/g)].map(m => m[1] + ">" + m[2]).sort();
ok(JSON.stringify(edges) === JSON.stringify(["C13>C2","C14>C13","C15>C14","C16>C15"]), `route edges ${edges.join(",")}`);
ok(!/<script|https?:\/\/(?!www\.w3\.org)/.test(svg), "drawing has no scripts or external links");
ok(!els.result.innerHTML.includes("10-step limit"), "no cut-off warning on the sample (blast C2)");
els.root.value = "C5"; els.blast.onclick(); ok(!els.result.innerHTML.includes("<svg") && els.result.innerHTML.includes("Nothing rests on C5."), "C5: no drawing, nothing-rests note");
els.root.value = "C3"; els.blast.onclick(); ok(els.result.innerHTML.includes("Pick one of the flagged claims"), "C3 refused with flagged wording");
// Drawing layout: caption and legend are whole HTML text; no "also rests on" label sits on a box or
// outside the drawing, for every flagged claim in the sample and for a made-up wider graph.
const { blastSvg } = await import(pathToFileURL(path.join(dir, "graph.js")).href);
const layout = (html) => {
  const svg = (html.match(/<svg[\s\S]*<\/svg>/) || [""])[0]; if (!svg) return { probs: [], labels: [] };
  const W = +svg.match(/data-width="([\d.]+)"/)[1], H = +svg.match(/data-height="([\d.]+)"/)[1];
  const rects = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => m.slice(1).map(Number));
  const labs = [...svg.matchAll(/class="alsolabel" data-box="([\d.,]+)"[^>]*>([^<]*)</g)].map(m => ({ b: m[1].split(",").map(Number), t: m[2] }));
  const ov = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  const probs = [];
  for (const l of labs) { for (const r of rects) if (ov(l.b, r)) probs.push(`"${l.t}" on a box`); if (l.b[0] + l.b[2] > W || l.b[1] + l.b[3] > H) probs.push(`"${l.t}" outside`); }
  for (const r of rects) if (r[0] + r[2] > W || r[1] + r[3] > H) probs.push(`box outside`);
  for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) if (ov(labs[i].b, labs[j].b)) probs.push("labels overlap");
  return { probs, labels: labs.map(l => l.t), svg };
};
const CAP = /class="small gcap">Steps from C\d+ → +\(arrows point at what a claim rests on\)<\/p>/;
const LEG = /class="small gleg">Red: chosen flagged claim\. Thick border: rests on more than one claim here\. Dashed: another flagged claim\.<\/p>/;
for (const id of ["C2", "C5", "C8", "C12"]) {
  els.root.value = id; els.blast.onclick(); const h = els.result.innerHTML, L = layout(h);
  if (h.includes("<svg")) {
    ok(CAP.test(h) && LEG.test(h) && !/<svg[\s\S]*(Steps from|Red: chosen)[\s\S]*<\/svg>/.test(h), `${id}: caption and legend whole, outside the drawing`);
    ok(!L.probs.length, `${id}: labels clear of boxes and inside the drawing (${L.labels.join("; ") || "no labels"})${L.probs.length ? " " + L.probs.join(", ") : ""}`);
    ok(/style="display:block;width:100%;min-width:\d+px;max-width:\d+px;height:auto/.test(L.svg), `${id}: drawing scales with the page`);
  } else ok(id === "C5" || id === "C12", `${id}: no drawing (nothing rests on it)`);
}
els.root.value = "C8"; els.blast.onclick(); ok(layout(els.result.innerHTML).labels.includes("C16 also rests on C2"), "C8: label reads 'C16 also rests on C2'");
// Phone layout: only the table scrolls sideways. The row count, swipe hint, caption, drawing box and legend
// sit outside the table's scroll wrapper; the drawing has its own scroll box; each new result starts at the left.
const insideWrap = (h, re) => [...h.matchAll(/<div class="tablewrap">([\s\S]*?)<\/div>/g)].some(m => re.test(m[1]));
for (const id of ["C2", "C8"]) {
  els.root.value = id; els.result.scrollLeft = 250; els.blast.onclick(); const h = els.result.innerHTML;
  ok(/^<p class="count">/.test(h) && /<div class="tablewrap"><table>/.test(h), `${id}: count first, table in its own scroll wrapper`);
  ok(!insideWrap(h, /class="count"|gcap|gleg|<svg|swipe/), `${id}: count, hint, caption, drawing and legend outside the table's scroll wrapper`);
  ok(/<div class="gscroll"><svg[\s\S]*<\/svg><\/div>/.test(h) && !/gscroll[^]*?(Steps from|Red: chosen)[^]*?<\/svg><\/div>/.test(h), `${id}: drawing in its own scroll box, caption and legend outside it`);
  ok(els.result.scrollLeft === 0, `${id}: result scroll reset to the left edge`);
}
for (const b of els.buttons.children) if (b.dataset.q === "at_risk") { els.result.scrollLeft = 300; b.onclick(); }
ok(els.result.scrollLeft === 0 && /<\/table><\/div><p class="small swipe" hidden>Swipe the table sideways/.test(els.result.innerHTML), "at risk: scroll reset, swipe hint under the table (hidden until it overflows)");
// Swipe hint only when the table really overflows. Stand-in table wrapper with simulated widths.
const atRisk = [...els.buttons.children].find(b => b.dataset.q === "at_risk");
const hint = { hidden: true, classList: { contains: (c) => c === "swipe" } };
const wrap = { scrollWidth: 0, clientWidth: 0, nextElementSibling: hint };
els.result.querySelectorAll = (sel) => (sel === ".tablewrap" ? [wrap] : []);
wrap.scrollWidth = 358; wrap.clientWidth = 358; hint.hidden = false; atRisk.onclick();
ok(hint.hidden === true, "phone, table fits (358/358): swipe hint hidden");
wrap.scrollWidth = 359; wrap.clientWidth = 358; hint.hidden = false; atRisk.onclick();
ok(hint.hidden === true, "rounding slack (359/358): swipe hint hidden");
wrap.scrollWidth = 520; wrap.clientWidth = 358; atRisk.onclick();
ok(hint.hidden === false, "phone, table overflows (520/358): swipe hint shown");
wrap.clientWidth = 900; listeners.resize?.();
ok(typeof listeners.resize === "function" && hint.hidden === true, "after resize to wide (520/900): swipe hint hidden again");
wrap.clientWidth = 358; listeners.resize?.();
ok(hint.hidden === false, "after resize back to narrow: swipe hint shown again");
delete els.result.querySelectorAll;
const wide = blastSvg("C2", [{ claim: "C20", steps: 1, routes: ["C20 → C2"], also: ["C8", "C5"] }, { claim: "C21", steps: 1, routes: ["C21 → C2"], also: ["C8"] },
  { claim: "C22", steps: 2, routes: ["C22 → C20 → C2", "C22 → C21 → C2"], also: ["C5"] }, { claim: "C23", steps: 3, routes: ["C23 → C22 → C20 → C2"], also: [] }]);
const LW = layout(wide);
ok(CAP.test(wide) && LEG.test(wide) && !LW.probs.length && LW.labels.length === 2, `made-up wider graph: ${LW.labels.join("; ")}${LW.probs.length ? " " + LW.probs.join(", ") : ""}`);
for (const b of els.buttons.children) if (b.dataset.q === "at_risk") b.onclick();
ok(!els.result.innerHTML.includes("10-step limit"), "no cut-off warning on the sample (at risk)");
els.free.value = "MATCH (c:Claim {id: 'C16'}) CREATE (c)<-[:DEPENDS_ON]-(:Claim {id: 'C201'})<-[:DEPENDS_ON]-(:Claim {id: 'C202'})<-[:DEPENDS_ON]-(:Claim {id: 'C203'})<-[:DEPENDS_ON]-(:Claim {id: 'C204'})<-[:DEPENDS_ON]-(:Claim {id: 'C205'})<-[:DEPENDS_ON]-(:Claim {id: 'C206'})<-[:DEPENDS_ON]-(:Claim {id: 'C207'})<-[:DEPENDS_ON]-(:Claim {id: 'C208'})";
els.run.onclick();
for (const b of els.buttons.children) if (b.dataset.q === "at_risk") b.onclick();
ok(els.result.innerHTML.includes("Some chains reach the 10-step limit; results may be cut off."), "12-step chain: at-risk warning shown");
els.root.value = "C2"; els.blast.onclick();
ok(els.result.innerHTML.includes("Some chains reach the 10-step limit; results may be cut off."), "12-step chain: blast-radius warning shown");
els.free.value = "MATCH (c:Claim) RETURN count(c) AS n";
els.run.onclick(); console.log("free:", els.freeResult.innerHTML.slice(0, 80));
els.free.value = "MATCH (n) DETACH DELETE n"; els.run.onclick(); els.reset.onclick();
console.log("after reset:", els.stats.textContent, els.freeResult.innerHTML, "picker:", els.root.innerHTML.replace(/<[^>]+>/g, " ").trim());
els.root.value = "C2"; els.blast.onclick(); ok(!els.result.innerHTML.includes("10-step limit"), "after reset: warning gone");
process.exit(bad ? 1 : 0);
