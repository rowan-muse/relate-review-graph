// Small helpers shared by the page (app.js) and the Node check (tools/check_demo.mjs).

// Run one query and always return an envelope: the engine's own JSON, or
// {error: {message}} if the engine threw or returned something unreadable.
// params (optional) is an object of query parameters, e.g. {root: "C2"}.
export function safeRun(db, q, params) {
  try {
    return JSON.parse(db.execute(q, params ? JSON.stringify(params) : null));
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

// Claim IDs look like C2, C13. The blast-radius picker only accepts an ID of that
// shape that is also in the list of wrong claims read from the graph.
export function pickRoot(id, allowed) {
  const s = String(id ?? "");
  return /^C[0-9]+$/.test(s) && allowed.includes(s) ? s : null;
}

// Sort claim IDs by number: C2 before C12.
export const byClaimNumber = (a, b) => Number(a.slice(1)) - Number(b.slice(1));
