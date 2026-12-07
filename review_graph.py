#!/usr/bin/env python3
"""review_graph: a review protocol as a graph, stored in a Relate single-file store.

Claims, verdicts, reviewers and sources live in one file (store/review.rl).
Commands:
  load [json]                     build the store from a JSON file (default: data/sample_claims.json)
  query <name>                    run cypher/<name>.cypher (unreviewed, disagreements,
                                  who_checked_what, replaced, at_risk)
  report                          run all queries
  add-claim ID TEXT --by NAME --label LABEL [--depends ID ...] [--replaces ID [--reason TEXT]]
  check CLAIM_ID --by NAME --outcome confirmed|refuted|unclear [--note TEXT]
"""
import argparse, json, os, sys
import relate

ROOT = os.path.dirname(os.path.abspath(__file__))
STORE = os.path.join(ROOT, "store", "review.rl")
CYPHER = os.path.join(ROOT, "cypher")
LABELS = {"verified", "reported", "inferred", "unknown"}
OUTCOMES = {"confirmed", "refuted", "unclear"}
QUERIES = ["unreviewed", "disagreements", "who_checked_what", "replaced", "at_risk"]


def statements(path):
    text = "\n".join(l for l in open(path) if not l.strip().startswith("//"))
    return [s.strip() for s in text.split(";") if s.strip()]


def connect(read_only=False, store=None):
    store = store or STORE
    os.makedirs(os.path.dirname(store), exist_ok=True)
    return relate.connect(store, read_only=read_only)


def ensure_reviewer(conn, name, kind="ai"):
    conn.execute("MERGE (r:Reviewer {name: $name}) ON CREATE SET r.kind = $kind",
                 {"name": name, "kind": kind})


def add_replaces(conn, newer, older, reason=""):
    conn.execute("MATCH (a:Claim {id: $a}), (b:Claim {id: $b}) "
                 "CREATE (a)-[:REPLACES {reason: $reason}]->(b)",
                 {"a": newer, "b": older, "reason": reason or ""})


def add_claim(conn, c):
    if c["label"] not in LABELS:
        sys.exit(f"bad label {c['label']!r}; use one of {sorted(LABELS)}")
    ensure_reviewer(conn, c["made_by"])
    conn.execute(
        "MATCH (r:Reviewer {name: $by}) "
        "CREATE (r)-[:MADE]->(:Claim {id: $id, text: $text, label: $label})",
        {"by": c["made_by"], "id": c["id"], "text": c["text"], "label": c["label"]})
    for s in c.get("sources", []):
        conn.execute("MATCH (s:Source {id: $s}), (c:Claim {id: $c}) CREATE (s)-[:SUPPORTS]->(c)",
                     {"s": s, "c": c["id"]})
    for d in c.get("depends_on", []):
        conn.execute("MATCH (a:Claim {id: $a}), (b:Claim {id: $b}) CREATE (a)-[:DEPENDS_ON]->(b)",
                     {"a": c["id"], "b": d})
    if c.get("replaces"):
        add_replaces(conn, c["id"], c["replaces"], c.get("replace_reason", ""))


def add_verdict(conn, v):
    if v["outcome"] not in OUTCOMES:
        sys.exit(f"bad outcome {v['outcome']!r}; use one of {sorted(OUTCOMES)}")
    ensure_reviewer(conn, v["by"])
    found = list(conn.execute("MATCH (c:Claim {id: $c}) RETURN c.id AS id", {"c": v["claim"]}))
    if not found:
        sys.exit(f"no claim {v['claim']!r}")
    conn.execute(
        "MATCH (r:Reviewer {name: $by}), (c:Claim {id: $c}) "
        "CREATE (r)-[:GAVE]->(:Verdict {id: $id, outcome: $outcome, note: $note})-[:CHECKED]->(c)",
        {"by": v["by"], "c": v["claim"], "id": v["id"], "outcome": v["outcome"],
         "note": v.get("note", "")})


def load(path, store=None, quiet=False):
    store = store or STORE
    data = json.load(open(path))
    if os.path.exists(store):
        os.remove(store)
    conn = connect(store=store)
    for s in statements(os.path.join(CYPHER, "schema.cypher")):
        conn.execute(s)
    conn.autocommit = False
    for r in data["reviewers"]:
        ensure_reviewer(conn, r["name"], r["kind"])
    for s in data["sources"]:
        conn.execute("CREATE (:Source {id: $id, kind: $kind, ref: $ref})", s)
    # claims in two passes so DEPENDS_ON/REPLACES can point forward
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
    counts = list(conn.execute(
        "MATCH (n) RETURN labels(n)[0] AS kind, count(n) AS n ORDER BY kind"))
    rels = list(conn.execute(
        "MATCH ()-[r]->() RETURN type(r) AS rel, count(r) AS n ORDER BY rel"))
    conn.close()
    if quiet:
        return
    print("loaded", os.path.relpath(store))
    for row in counts + rels:
        print("  ", row.get("kind") or row.get("rel"), row["n"])


def run_query(name, conn=None):
    own = conn is None
    conn = conn or connect(read_only=True)
    rows = []
    for s in statements(os.path.join(CYPHER, f"{name}.cypher")):
        rows = [r.data() for r in conn.execute(s)]
    if own:
        conn.close()
    return rows


def show(name, rows):
    print(f"\n== {name} ({len(rows)} rows)")
    for r in rows:
        print("  " + " | ".join(f"{k}={v}" for k, v in r.items()))


def next_verdict_id(conn):
    n = list(conn.execute("MATCH (v:Verdict) RETURN count(v) AS n"))[0]["n"]
    return f"V{n + 1}"


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    l = sub.add_parser("load"); l.add_argument("json", nargs="?", default=os.path.join(ROOT, "data", "sample_claims.json"))
    q = sub.add_parser("query"); q.add_argument("name", choices=QUERIES)
    sub.add_parser("report")
    a = sub.add_parser("add-claim"); a.add_argument("id"); a.add_argument("text")
    a.add_argument("--by", required=True); a.add_argument("--label", required=True, choices=sorted(LABELS))
    a.add_argument("--depends", nargs="*", default=[]); a.add_argument("--replaces")
    a.add_argument("--reason", default="", help="why this claim replaces the older one")
    c = sub.add_parser("check"); c.add_argument("claim")
    c.add_argument("--by", required=True); c.add_argument("--outcome", required=True, choices=sorted(OUTCOMES))
    c.add_argument("--note", default="")
    args = p.parse_args()

    if args.cmd == "load":
        load(args.json)
    elif args.cmd == "query":
        show(args.name, run_query(args.name))
    elif args.cmd == "report":
        conn = connect(read_only=True)
        for n in QUERIES:
            show(n, run_query(n, conn))
        conn.close()
    elif args.cmd == "add-claim":
        conn = connect()
        add_claim(conn, {"id": args.id, "text": args.text, "label": args.label, "made_by": args.by,
                         "depends_on": args.depends, "replaces": args.replaces,
                         "replace_reason": args.reason})
        conn.close(); print("added", args.id)
    elif args.cmd == "check":
        conn = connect()
        vid = next_verdict_id(conn)
        add_verdict(conn, {"id": vid, "claim": args.claim, "by": args.by,
                           "outcome": args.outcome, "note": args.note})
        conn.close(); print("added", vid, "on", args.claim)


if __name__ == "__main__":
    main()
