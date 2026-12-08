// Small graph drawing for the blast-radius result. Plain SVG built as a string:
// no libraries, no external scripts. Shared by the page (app.js) and the checks.
//
// items: [{claim, steps, routes: ["C16 → C15 → C14 → C13 → C2", ...], also: ["C8"]}]
// Columns run left to right by steps from the chosen flagged claim (column 0).
// Arrows point at what a claim rests on, the same as "→" in the tables.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function blastSvg(root, items) {
  if (!items || !items.length) return "";
  const col = new Map([[root, 0]]);
  for (const it of items) col.set(it.claim, Number(it.steps));
  // Edges along every route: in "A → B", A rests on B.
  const edges = new Map();
  for (const it of items) {
    for (const r of it.routes || []) {
      const ids = String(r).split("→").map((s) => s.trim()).filter(Boolean);
      for (let i = 0; i + 1 < ids.length; i++) edges.set(ids[i] + ">" + ids[i + 1], { from: ids[i], to: ids[i + 1], also: false });
    }
  }
  // Other flagged claims a dependent also rests on (directly or through a chain): dashed, in column 0 under the root.
  const others = [];
  for (const it of items) {
    for (const o of it.also || []) {
      if (!col.has(o)) { col.set(o, 0); others.push(o); }
      edges.set(it.claim + ">" + o, { from: it.claim, to: o, also: true });
    }
  }
  const W = 130, H = 64, BW = 74, BH = 34, PAD = 20;
  const byCol = new Map();
  for (const [id, c] of col) {
    if (!byCol.has(c)) byCol.set(c, []);
    byCol.get(c).push(id);
  }
  const num = (id) => Number(String(id).slice(1)) || 0;
  const pos = new Map();
  let maxRows = 1, maxCol = 0;
  for (const [c, ids] of byCol) {
    ids.sort((a, b) => (a === root ? -1 : b === root ? 1 : num(a) - num(b)));
    ids.forEach((id, i) => pos.set(id, { x: PAD + c * W, y: PAD + i * H }));
    maxRows = Math.max(maxRows, ids.length);
    maxCol = Math.max(maxCol, c);
  }
  // "Also rests on" labels: one per other flagged claim, written in the empty gap under its box
  // (every row has a free band between boxes), so a label never sits on a box.
  const alsoBy = new Map();
  for (const e of edges.values()) if (e.also) { if (!alsoBy.has(e.to)) alsoBy.set(e.to, []); alsoBy.get(e.to).push(e.from); }
  const CH = 8.4, LF = 14; // rough character width at 14px, label font size
  const labels = [];
  for (const [to, froms] of alsoBy) {
    const b = pos.get(to); if (!b) continue;
    froms.sort((x, y) => num(x) - num(y));
    const txt = `${froms.join(", ")} also ${froms.length > 1 ? "rest" : "rests"} on ${to}`;
    labels.push({ txt, x: b.x, y: b.y + BH + 4, w: Math.ceil(txt.length * CH), h: LF + 4 });
  }
  let width = PAD * 2 + maxCol * W + BW;
  for (const l of labels) width = Math.max(width, l.x + l.w + PAD);
  const height = PAD + (maxRows - 1) * H + BH + 30;
  const incoming = new Map();
  for (const e of edges.values()) incoming.set(e.from, (incoming.get(e.from) || 0) + 1);
  // Responsive: shrinks with the screen down to 75% of natural size; below that only the drawing's own
  // box (.gscroll, overflow-x:auto) scrolls sideways, so labels stay readable on a phone and the
  // caption and legend above and below it stay put.
  let s = `<p class="small gcap">Steps from ${esc(root)} →  (arrows point at what a claim rests on)</p>`;
  s += `<div class="gscroll"><svg xmlns="http://www.w3.org/2000/svg" id="blastGraph" role="img" viewBox="0 0 ${width} ${height}" ` +
    `data-width="${width}" data-height="${height}" ` +
    `style="display:block;width:100%;min-width:${Math.round(width * 0.75)}px;max-width:${width}px;height:auto;font-family:system-ui,sans-serif" ` +
    `aria-label="Graph of claims resting on ${esc(root)}">`;
  s += `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">` +
    `<path d="M0,0 L10,5 L0,10 z" fill="#4b5650"/></marker></defs>`;
  let alsoLane = 0;
  for (const e of edges.values()) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const x2 = b.x + BW, y2 = b.y + BH / 2;
    // Route steps run box to box. "Also rests on" links stay in the empty bands: down into the gap under
    // the dependent's row (below any label there), left along that gap, down a lane between the first two
    // columns, then into the other flagged claim. They never cross a box.
    let d;
    if (e.also) {
      const lane = PAD + BW + 10 + (alsoLane++ % 8) * 6, gy = a.y + BH + 25;
      d = `M${a.x + BW / 2},${a.y + BH} L${a.x + BW / 2},${gy} L${lane},${gy} L${lane},${y2} L${x2},${y2}`;
    } else {
      d = `M${a.x},${a.y + BH / 2} C${(a.x + x2) / 2},${a.y + BH / 2} ${(a.x + x2) / 2},${y2} ${x2},${y2}`;
    }
    s += `<path class="edge${e.also ? " also" : ""}" data-from="${esc(e.from)}" data-to="${esc(e.to)}" ` +
      `d="${d}" fill="none" stroke="${e.also ? "#8a6d1f" : "#4b5650"}" ` +
      `stroke-width="1.6"${e.also ? ' stroke-dasharray="5 4"' : ""} marker-end="url(#arr)"/>`;
  }
  for (const [id, p] of pos) {
    const isRoot = id === root, isOther = others.includes(id);
    const stroke = isRoot ? "#a3261b" : isOther ? "#8a6d1f" : "#2f5d46";
    const conv = (incoming.get(id) || 0) > 1;
    s += `<g class="node${isRoot ? " root" : ""}${isOther ? " other" : ""}${conv ? " converge" : ""}" data-id="${esc(id)}">` +
      `<rect x="${p.x}" y="${p.y}" width="${BW}" height="${BH}" rx="7" fill="#fff" stroke="${stroke}" stroke-width="${isRoot || conv ? 2.6 : 1.6}"` +
      `${isOther ? ' stroke-dasharray="5 4"' : ""}/>` +
      `<text x="${p.x + BW / 2}" y="${p.y + BH / 2 + 6}" font-size="17" font-weight="700" fill="#1d2420" text-anchor="middle">${esc(id)}</text></g>`;
  }
  for (const l of labels) {
    s += `<text class="alsolabel" data-box="${l.x},${l.y},${l.w},${l.h}" x="${l.x}" y="${l.y + LF}" font-size="${LF}" fill="#8a6d1f">${esc(l.txt)}</text>`;
  }
  s += "</svg></div>";
  s += `<p class="small gleg">Red: chosen flagged claim. Thick border: rests on more than one claim here. Dashed: another flagged claim.</p>`;
  return s;
}
