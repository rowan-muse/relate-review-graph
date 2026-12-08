// Small helpers shared by the page (app.js) and the Node check (tools/check_demo.mjs).

// Run one query and always return an envelope: the engine's own JSON, or
// {error: {message}} if the engine threw or returned something unreadable.
export function safeRun(db, q) {
  try {
    return JSON.parse(db.execute(q, null));
  } catch (err) {
    return { error: { message: String((err && err.message) || err) } };
  }
}

// The single value of a one-row, one-column result, as plain text ("?" if missing).
export function scalar(env) {
  if (!env || env.error || !env.rows || !env.rows.length) return "?";
  const row = env.rows[0];
  let v = Array.isArray(row) ? row[0] : Object.values(row)[0];
  if (v && typeof v === "object" && "value" in v) v = v.value;
  return v === null || v === undefined ? "?" : String(v);
}
