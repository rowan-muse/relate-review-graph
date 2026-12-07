"""Integration tests: run the five queries on the sample record and on small edge-case fixtures.

Run from the repo root:  python -m unittest discover -s tests -v
Needs only relate-db (see requirements.txt). Each test builds its own temporary store.
"""
import json, os, sys, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import review_graph as rg  # noqa: E402


def build(data):
    """Load a fixture dict into a fresh temporary store and return an open connection."""
    d = tempfile.mkdtemp()
    path, store = os.path.join(d, "fixture.json"), os.path.join(d, "store", "t.rl")
    json.dump(data, open(path, "w"))
    rg.load(path, store=store, quiet=True)
    return rg.connect(store=store)


def fixture(claims, verdicts, reviewers=("A", "B", "C")):
    return {"reviewers": [{"name": n, "kind": "ai"} for n in reviewers], "sources": [],
            "claims": claims, "verdicts": verdicts}


def claim(cid, by="A", **kw):
    return {"id": cid, "text": f"claim {cid}", "label": "inferred", "made_by": by, "sources": [], **kw}


def verdict(vid, cid, by, outcome, note="n"):
    return {"id": vid, "claim": cid, "by": by, "outcome": outcome, "note": note}


class SampleRecord(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.conn = build(json.load(open(os.path.join(ROOT, "data", "sample_claims.json"))))

    @classmethod
    def tearDownClass(cls):
        cls.conn.close()

    def q(self, name):
        return rg.run_query(name, self.conn)

    def test_size(self):
        n = list(self.conn.execute("MATCH (n) RETURN count(n) AS n"))[0]["n"]
        e = list(self.conn.execute("MATCH ()-[r]->() RETURN count(r) AS n"))[0]["n"]
        self.assertEqual((n, e), (34, 52))

    def test_unreviewed(self):
        self.assertEqual([r["claim"] for r in self.q("unreviewed")], ["C10", "C11", "C13", "C3", "C6"])

    def test_disagreements(self):
        self.assertEqual([r["claim"] for r in self.q("disagreements")], ["C12", "C4"])

    def test_who_checked_what(self):
        rows = self.q("who_checked_what")
        self.assertEqual(len(rows), 11)
        self.assertEqual([(r["reviewer"], r["claim"]) for r in rows if r["self_check"]], [("Rowan", "C3")])

    def test_replaced(self):
        rows = self.q("replaced")
        self.assertEqual([(r["old_claim"], r["new_claim"]) for r in rows], [("C2", "C3"), ("C5", "C6")])
        self.assertTrue(all(r["reason"] for r in rows), "every replacement carries a reason")

    def test_at_risk(self):
        rows = self.q("at_risk")
        self.assertEqual([(r["claim"], r["rests_on"], r["chain"]) for r in rows], [("C13", "C2", ["C13", "C2"])])


class EdgeCases(unittest.TestCase):
    def run_on(self, data, name):
        conn = build(data)
        try:
            return rg.run_query(name, conn)
        finally:
            conn.close()

    def test_same_reviewer_changing_verdict_is_not_a_disagreement(self):
        data = fixture([claim("X1")], [verdict("V1", "X1", "B", "confirmed"), verdict("V2", "X1", "B", "refuted")])
        self.assertEqual(self.run_on(data, "disagreements"), [])

    def test_two_reviewers_differing_is_a_disagreement(self):
        data = fixture([claim("X1")], [verdict("V1", "X1", "B", "confirmed"), verdict("V2", "X1", "C", "refuted")])
        self.assertEqual([r["claim"] for r in self.run_on(data, "disagreements")], ["X1"])

    def test_verdict_with_null_note_still_appears(self):
        conn = build(fixture([claim("X1")], [verdict("V1", "X1", "B", "confirmed")]))
        try:
            conn.execute("MATCH (r:Reviewer {name: 'C'}), (c:Claim {id: 'X1'}) "
                         "CREATE (r)-[:GAVE]->(:Verdict {id: 'V2', outcome: 'refuted'})-[:CHECKED]->(c)")
            rows = rg.run_query("disagreements", conn)
        finally:
            conn.close()
        self.assertEqual(len(rows), 1)
        self.assertEqual(len(rows[0]["verdicts"]), 2, "the verdict with no note must not be dropped")

    def test_replaced_returns_reason(self):
        data = fixture([claim("X1"), claim("X2", replaces="X1", replace_reason="measured, not guessed")], [])
        rows = self.run_on(data, "replaced")
        self.assertEqual([(r["old_claim"], r["reason"]) for r in rows], [("X1", "measured, not guessed")])

    def test_multi_path_dependency_gives_one_at_risk_row(self):
        # X4 rests on bad X1 two ways (X4->X2->X1 and X4->X3->X2->X1) and directly (X4->X1).
        data = fixture([claim("X1"), claim("X2", depends_on=["X1"]), claim("X3", depends_on=["X2"]),
                        claim("X4", depends_on=["X1", "X2", "X3"])],
                       [verdict("V1", "X1", "B", "refuted")])
        rows = self.run_on(data, "at_risk")
        self.assertEqual([r["claim"] for r in rows], ["X2", "X3", "X4"])
        x4 = rows[2]
        self.assertEqual(x4["chain"], ["X4", "X1"], "shortest chain first")


if __name__ == "__main__":
    unittest.main()
