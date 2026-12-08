// Stand-in-page check: runs the page's own app.js against the real engine with a tiny fake DOM.
// Usage: node tools/check_page.mjs [dir]   (dir defaults to demo-site)
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const dir = path.resolve(process.argv[2] || "demo-site");
globalThis.fetch = async (u) => { const p = u instanceof URL ? fileURLToPath(u) : path.join(dir, String(u));
  return new Response(fs.readFileSync(p), { headers: { "content-type": p.endsWith(".wasm") ? "application/wasm" : "text/plain" } }); };
const els = {};
const mk = (id) => (els[id] ??= { id, innerHTML: "", textContent: "", value: "", hidden: false, children: [], classList: { toggle() {} },
  appendChild(c) { this.children.push(c); }, insertAdjacentHTML(_, h) { this.innerHTML += h; } });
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
els.run.onclick(); console.log("free:", els.freeResult.innerHTML.slice(0, 80));
els.free.value = "MATCH (n) DETACH DELETE n"; els.run.onclick(); els.reset.onclick();
console.log("after reset:", els.stats.textContent, els.freeResult.innerHTML, "picker:", els.root.innerHTML.replace(/<[^>]+>/g, " ").trim());
