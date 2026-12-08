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
    ids.forEach((id, i) => pos.set(id, { x: PAD + c * W, y: PAD + 18 + i * H }));
    maxRows = Math.max(maxRows, ids.length);
    maxCol = Math.max(maxCol, c);
  }
  const width = PAD * 2 + maxCol * W + BW, height = PAD * 2 + 18 + (maxRows - 1) * H + BH + 22;
  const incoming = new Map();
  for (const e of edges.values()) incoming.set(e.from, (incoming.get(e.from) || 0) + 1);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" id="blastGraph" role="img" viewBox="0 0 ${width} ${height}" ` +
    `style="width:100%;max-width:${width}px;height:auto;font-family:system-ui,sans-serif" ` +
    `aria-label="Graph of claims resting on ${esc(root)}">`;
  s += `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">` +
    `<path d="M0,0 L10,5 L0,10 z" fill="#4b5650"/></marker></defs>`;
  s += `<text x="${PAD}" y="${PAD}" font-size="13" fill="#4b5650">Steps from ${esc(root)} →  (arrows point at what a claim rests on)</text>`;
  for (const e of edges.values()) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const x2 = b.x + BW, y2 = b.y + BH / 2;
    // Route steps run box to box; "also rests on" links drop below the dependent and run left, clear of the route.
    const d = e.also
      ? `M${a.x + BW / 2},${a.y + BH} C${a.x + BW / 2},${y2} ${a.x + BW / 2},${y2} ${a.x},${y2} L${x2},${y2}`
      : `M${a.x},${a.y + BH / 2} C${(a.x + x2) / 2},${a.y + BH / 2} ${(a.x + x2) / 2},${y2} ${x2},${y2}`;
    s += `<path class="edge${e.also ? " also" : ""}" data-from="${esc(e.from)}" data-to="${esc(e.to)}" ` +
      `d="${d}" fill="none" stroke="${e.also ? "#8a6d1f" : "#4b5650"}" ` +
      `stroke-width="1.6"${e.also ? ' stroke-dasharray="5 4"' : ""} marker-end="url(#arr)"/>`;
    if (e.also) s += `<text x="${(a.x + x2) / 2}" y="${y2 - 6}" font-size="12" fill="#8a6d1f" text-anchor="middle">${esc(e.from)} also rests on ${esc(e.to)}</text>`;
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
  s += `<text x="${PAD}" y="${height - 6}" font-size="12" fill="#4b5650">Red: chosen flagged claim. Thick border: rests on more than one claim here. Dashed: another flagged claim.</text>`;
  return s + "</svg>";
}
