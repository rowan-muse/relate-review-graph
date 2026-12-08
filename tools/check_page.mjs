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
