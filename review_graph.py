#!/usr/bin/env python3
"""review_graph: a review protocol as a graph, stored in a Relate single-file store.

Claims, verdicts, reviewers and sources live in one file (store/review.rl).
Commands:
  load [json]                     build the store from a JSON file (default: data/sample_claims.json)
  query <name>                    run cypher/<name>.cypher (unreviewed, disagreements,
                                  who_checked_what, replaced, at_risk)
  blast CLAIM_ID                  blast radius: everything resting on one flagged claim
                                  (refuted or replaced), every route, up to 10 steps
  report                          run all queries, plus the blast radius of each flagged claim
  add-claim ID TEXT --by NAME --label LABEL [--depends ID ...] [--replaces ID [--reason TEXT]]
                                  [--new-reviewer --kind ai|human]
  check CLAIM_ID --by NAME --outcome confirmed|refuted|unclear [--note TEXT]
                                  [--new-reviewer --kind ai|human]

Reviewer names must already exist: a typo is an error, not a new reviewer.
Pass --new-reviewer with --kind to add someone new.
"""
import argparse, json, os, re, shutil, sys
import relate

ROOT = os.path.dirname(os.path.abspath(__file__))
STORE = os.path.join(ROOT, "store", "review.rl")
CYPHER = os.path.join(ROOT, "cypher")
LABELS = {"verified", "reported", "inferred", "unknown"}
OUTCOMES = {"confirmed", "refuted", "unclear"}
KINDS = {"ai", "human"}
QUERIES = ["unreviewed", "disagreements", "who_checked_what", "replaced", "at_risk"]


class ReviewError(Exception):
    """A bad record, refused before anything is written."""


def statements(path):
    # Splits on ';' - a semicolon inside a string literal would break this (the shipped files have none).
    with open(path, encoding="utf-8") as f:
        text = "\n".join(l for l in f if not l.strip().startswith("//"))
    return [s.strip() for s in text.split(";") if s.strip()]


def connect(read_only=False, store=None):
    store = store or STORE
    os.makedirs(os.path.dirname(store), exist_ok=True)
    return relate.connect(store, read_only=read_only)


def existing(conn, label, key, values):
    """The subset of `values` that exist as (:label {key: value})."""
    values = list(values)
    if not values:
        return set()
    rows = conn.execute(f"MATCH (n:{label}) WHERE n.{key} IN $vals RETURN n.{key} AS v", {"vals": values})
    return {r["v"] for r in rows}


def reviewer_names(conn):
    return sorted(r["v"] for r in conn.execute("MATCH (r:Reviewer) RETURN r.name AS v"))


def create_reviewer(conn, name, kind):
    if kind not in KINDS:
        raise ReviewError(f"bad reviewer kind {kind!r}; use one of {sorted(KINDS)}")
    conn.execute("CREATE (:Reviewer {name: $name, kind: $kind})", {"name": name, "kind": kind})


def require_reviewer(conn, name, new_kind=None):
    """The reviewer must exist, unless new_kind is given (then it is created with that kind)."""
    if existing(conn, "Reviewer", "name", [name]):
        return
    if new_kind is None:
        raise ReviewError(f"no reviewer {name!r} (existing: {', '.join(reviewer_names(conn))}). "
                          "To add a new reviewer, pass --new-reviewer --kind ai|human.")
    create_reviewer(conn, name, new_kind)


def add_replaces(conn, newer, older, reason=""):
    conn.execute("MATCH (a:Claim {id: $a}), (b:Claim {id: $b}) "
                 "CREATE (a)-[:REPLACES {reason: $reason}]->(b)",
                 {"a": newer, "b": older, "reason": reason or ""})


def add_claim(conn, c, new_kind=None):
    """Add one claim. Every check runs before the first write."""
    cid = c["id"]
    if c["label"] not in LABELS:
        raise ReviewError(f"bad label {c['label']!r}; use one of {sorted(LABELS)}")
    if existing(conn, "Claim", "id", [cid]):
        raise ReviewError(f"claim {cid!r} already exists; pick a new ID")
    deps = list(c.get("depends_on") or [])
    srcs = list(c.get("sources") or [])
    rep = c.get("replaces")
    if rep == cid:
        raise ReviewError(f"claim {cid!r} cannot replace itself")
    wanted = set(deps) | ({rep} if rep else set())
    missing = sorted(wanted - existing(conn, "Claim", "id", wanted))
    if missing:
        raise ReviewError(f"claim {cid!r} refers to claims that don't exist: {', '.join(missing)}")
    missing = sorted(set(srcs) - existing(conn, "Source", "id", srcs))
    if missing:
        raise ReviewError(f"claim {cid!r} cites sources that don't exist: {', '.join(missing)}")
    require_reviewer(conn, c["made_by"], new_kind)
    conn.execute(
        "MATCH (r:Reviewer {name: $by}) "
        "CREATE (r)-[:MADE]->(:Claim {id: $id, text: $text, label: $label, illustrative: $ill})",
        {"by": c["made_by"], "id": cid, "text": c["text"], "label": c["label"],
         "ill": bool(c.get("illustrative", False))})
    for s in srcs:
        conn.execute("MATCH (s:Source {id: $s}), (c:Claim {id: $c}) CREATE (s)-[:SUPPORTS]->(c)",
                     {"s": s, "c": cid})
    for d in deps:
        conn.execute("MATCH (a:Claim {id: $a}), (b:Claim {id: $b}) CREATE (a)-[:DEPENDS_ON]->(b)",
                     {"a": cid, "b": d})
    if rep:
        add_replaces(conn, cid, rep, c.get("replace_reason", ""))


def add_verdict(conn, v, new_kind=None):
    if v["outcome"] not in OUTCOMES:
        raise ReviewError(f"bad outcome {v['outcome']!r}; use one of {sorted(OUTCOMES)}")
    if not existing(conn, "Claim", "id", [v["claim"]]):
        raise ReviewError(f"no claim {v['claim']!r}")
    require_reviewer(conn, v["by"], new_kind)
    conn.execute(
        "MATCH (r:Reviewer {name: $by}), (c:Claim {id: $c}) "
        "CREATE (r)-[:GAVE]->(:Verdict {id: $id, outcome: $outcome, note: $note})-[:CHECKED]->(c)",
        {"by": v["by"], "c": v["claim"], "id": v["id"], "outcome": v["outcome"],
         "note": v.get("note", "")})


def validate(data):
    """Check a whole JSON record before any store is touched."""
    ids = {"reviewer": [r["name"] for r in data["reviewers"]],
           "source": [s["id"] for s in data["sources"]],
           "claim": [c["id"] for c in data["claims"]],
           "verdict": [v["id"] for v in data["verdicts"]]}
    for kind, vals in ids.items():
        dups = sorted({i for i in vals if vals.count(i) > 1})
        if dups:
            raise ReviewError(f"duplicate {kind} IDs: {', '.join(dups)}")
    for r in data["reviewers"]:
        if r.get("kind") not in KINDS:
            raise ReviewError(f"reviewer {r['name']!r} has bad kind {r.get('kind')!r}; use ai or human")
    rset, sset, cset = set(ids["reviewer"]), set(ids["source"]), set(ids["claim"])
    for c in data["claims"]:
        if c["made_by"] not in rset:
            raise ReviewError(f"claim {c['id']!r}: no reviewer {c['made_by']!r} in the reviewers list")
        if c.get("replaces") == c["id"]:
            raise ReviewError(f"claim {c['id']!r} cannot replace itself")
        refs = set(c.get("depends_on", [])) | ({c["replaces"]} if c.get("replaces") else set())
        if refs - cset:
            raise ReviewError(f"claim {c['id']!r} refers to claims that don't exist: "
                              f"{', '.join(sorted(refs - cset))}")
        if set(c.get("sources", [])) - sset:
            raise ReviewError(f"claim {c['id']!r} cites sources that don't exist: "
                              f"{', '.join(sorted(set(c['sources']) - sset))}")
    for v in data["verdicts"]:
        if v["by"] not in rset:
            raise ReviewError(f"verdict {v['id']!r}: no reviewer {v['by']!r} in the reviewers list")
        if v["claim"] not in cset:
            raise ReviewError(f"verdict {v['id']!r}: no claim {v['claim']!r}")


def _remove(path):
    for p in (path, path + "-wal", path + "-shm", path + "-journal"):
        if os.path.isdir(p):
            shutil.rmtree(p)
        elif os.path.exists(p):
            os.remove(p)


def load(path, store=None, quiet=False):
    """Build the store from JSON. Built in a temp file; swapped in only if everything succeeds."""
    store = store or STORE
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    validate(data)
    os.makedirs(os.path.dirname(store), exist_ok=True)
    root, ext = os.path.splitext(store)
    tmp = f"{root}.building{ext or '.rl'}"  # keep the .rl suffix so Relate makes a single file
    _remove(tmp)
    conn = None
    try:
        conn = connect(store=tmp)
        for s in statements(os.path.join(CYPHER, "schema.cypher")):
            conn.execute(s)
        conn.autocommit = False
        for r in data["reviewers"]:
            create_reviewer(conn, r["name"], r["kind"])
        for s in data["sources"]:
            conn.execute("CREATE (:Source {id: $id, kind: $kind, ref: $ref})", s)
        # claims in two passes so DEPENDS_ON/REPLACES can point forward (validate() checked them)
        for c in data["claims"]:
            add_claim(conn, {**c, "depends_on": [], "replaces": None})
        for c in data["claims"]:
            for d in c.get("depends_on", []):
                conn.execute("MATCH (a:Claim {id: $a}), (b:Claim {id: $b}) CREATE (a)-[:DEPENDS_ON]->(b)",
                             {"a": c["id"], "b": d})
            if c.get("replaces"):
                add_replaces(conn, c["id"], c["replaces"], c.get("replace_reason", ""))
        for v in data["verdicts"]:
            add_verdict(conn, v)
        conn.commit()
        counts = list(conn.execute("MATCH (n) RETURN labels(n)[0] AS kind, count(n) AS n ORDER BY kind"))
        rels = list(conn.execute("MATCH ()-[r]->() RETURN type(r) AS rel, count(r) AS n ORDER BY rel"))
        conn.close()
        conn = None
        os.replace(tmp, store)
    finally:
        if conn is not None:
            conn.close()
        _remove(tmp)
    if quiet:
        return
    print("loaded", os.path.relpath(store))
    for row in counts + rels:
        print("  ", row.get("kind") or row.get("rel"), row["n"])


def run_query(name, conn=None, params=None):
    own = conn is None
    conn = conn or connect(read_only=True)
    try:
        rows = []
        for s in statements(os.path.join(CYPHER, f"{name}.cypher")):
            rows = [r.data() for r in (conn.execute(s, params) if params else conn.execute(s))]
        return rows
    finally:
        if own:
            conn.close()


def claim_number(cid):
    return int(cid[1:])


CUTOFF_WARNING = "Some chains reach the 10-step limit; results may be cut off."


def flagged_claims(conn=None):
    """IDs of flagged claims (refuted by at least one verdict, or replaced), in number order."""
    return sorted((r["id"] for r in run_query("flagged_claims", conn)), key=claim_number)


wrong_claims = flagged_claims  # older name, kept for scripts that used it


def at_risk_cut_off(conn=None):
    """True if some chain reaches the 10-step limit, so At risk may have missed something."""
    rows = run_query("at_risk_cutoff", conn)
    return bool(rows and rows[0]["cut_off"])


def blast_cut_off(root, conn=None):
    """True if the blast radius of root reaches the 10-step limit with more beyond it."""
    rows = run_query("blast_cutoff", conn, {"root": root})
    return bool(rows and rows[0]["cut_off"])


def blast(root, conn=None):
    """Everything resting on one flagged claim. The ID must look like C<number> and be a flagged claim."""
    own = conn is None
    conn = conn or connect(read_only=True)
    try:
        if not re.fullmatch(r"C[0-9]+", str(root)):
            raise ReviewError(f"bad claim ID {root!r}; claim IDs look like C2")
        flagged = flagged_claims(conn)
        if root not in flagged:
            raise ReviewError(f"{root} is not a flagged claim (refuted or replaced): pick one of {', '.join(flagged)}")
        return run_query("blast_radius", conn, {"root": root})
    finally:
        if own:
            conn.close()


def show(name, rows):
    print(f"\n== {name} ({len(rows)} rows)")
    for r in rows:
        print("  " + " | ".join(f"{k}={v}" for k, v in r.items()))


def next_verdict_id(conn):
    """One past the highest numeric V-id (count+1 could collide after a deletion)."""
    nums = []
    for r in conn.execute("MATCH (v:Verdict) RETURN v.id AS id"):
        m = re.fullmatch(r"V(\d+)", str(r["id"]))
        if m:
            nums.append(int(m.group(1)))
    return f"V{max(nums, default=0) + 1}"


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    l = sub.add_parser("load"); l.add_argument("json", nargs="?", default=os.path.join(ROOT, "data", "sample_claims.json"))
    q = sub.add_parser("query"); q.add_argument("name", choices=QUERIES)
    b = sub.add_parser("blast"); b.add_argument("claim")
    sub.add_parser("report")
    a = sub.add_parser("add-claim"); a.add_argument("id"); a.add_argument("text")
    a.add_argument("--by", required=True); a.add_argument("--label", required=True, choices=sorted(LABELS))
    a.add_argument("--depends", nargs="*", default=[]); a.add_argument("--replaces")
    a.add_argument("--reason", default="", help="why this claim replaces the older one")
    c = sub.add_parser("check"); c.add_argument("claim")
    c.add_argument("--by", required=True); c.add_argument("--outcome", required=True, choices=sorted(OUTCOMES))
    c.add_argument("--note", default="")
    for sp in (a, c):
        sp.add_argument("--new-reviewer", action="store_true", help="--by names a reviewer not yet in the store")
        sp.add_argument("--kind", choices=sorted(KINDS), help="kind of the new reviewer (needs --new-reviewer)")
    args = p.parse_args()

    new_kind = None
    if args.cmd in ("add-claim", "check"):
        if args.new_reviewer and not args.kind:
            p.error("--new-reviewer needs --kind ai|human")
        if args.kind and not args.new_reviewer:
            p.error("--kind is only used with --new-reviewer")
        new_kind = args.kind

    try:
        if args.cmd == "load":
            load(args.json)
        elif args.cmd == "query":
            conn = connect(read_only=True)
            try:
                show(args.name, run_query(args.name, conn))
                if args.name == "at_risk" and at_risk_cut_off(conn):
                    print("  warning:", CUTOFF_WARNING)
            finally:
                conn.close()
        elif args.cmd == "blast":
            conn = connect(read_only=True)
            try:
                show(f"blast radius of {args.claim}", blast(args.claim, conn))
                if blast_cut_off(args.claim, conn):
                    print("  warning:", CUTOFF_WARNING)
            finally:
                conn.close()
        elif args.cmd == "report":
            conn = connect(read_only=True)
            try:
                for n in QUERIES:
                    show(n, run_query(n, conn))
                    if n == "at_risk" and at_risk_cut_off(conn):
                        print("  warning:", CUTOFF_WARNING)
                for w in flagged_claims(conn):
                    show(f"blast radius of {w}", blast(w, conn))
                    if blast_cut_off(w, conn):
                        print("  warning:", CUTOFF_WARNING)
            finally:
                conn.close()
        elif args.cmd == "add-claim":
            conn = connect()
            try:
                add_claim(conn, {"id": args.id, "text": args.text, "label": args.label, "made_by": args.by,
                                 "depends_on": args.depends, "replaces": args.replaces,
                                 "replace_reason": args.reason}, new_kind)
            finally:
                conn.close()
            print("added", args.id)
        elif args.cmd == "check":
            conn = connect()
            try:
                vid = next_verdict_id(conn)
                add_verdict(conn, {"id": vid, "claim": args.claim, "by": args.by,
                                   "outcome": args.outcome, "note": args.note}, new_kind)
            finally:
                conn.close()
            print("added", vid, "on", args.claim)
    except ReviewError as e:
        sys.exit(f"error: {e}")


if __name__ == "__main__":
    main()
