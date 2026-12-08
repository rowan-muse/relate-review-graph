"""Integration tests: the six questions (five queries plus blast radius) on the sample record and on edge-case fixtures,
plus the write-side guards (bad references, phantom reviewers, verdict IDs, safe rebuilds).

Run from the repo root:  python -m unittest discover -s tests -v
Needs only relate-db (see requirements.txt). Each test builds its own temporary store;
all temporary folders are removed when the tests finish.
"""
import json, os, shutil, sys, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import review_graph as rg  # noqa: E402


_TMP = []


def tmpdir():
    d = tempfile.mkdtemp()
    _TMP.append(d)
    return d


def tearDownModule():
    for d in _TMP:
        shutil.rmtree(d, ignore_errors=True)


def write_fixture(data, d=None):
    d = d or tmpdir()
    path, store = os.path.join(d, "fixture.json"), os.path.join(d, "store", "t.rl")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)
    return path, store


def build(data):
    """Load a fixture dict into a fresh temporary store and return an open connection."""
    path, store = write_fixture(data)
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
        with open(os.path.join(ROOT, "data", "sample_claims.json"), encoding="utf-8") as f:
            cls.conn = build(json.load(f))

    @classmethod
    def tearDownClass(cls):
        cls.conn.close()

    def q(self, name):
        return rg.run_query(name, self.conn)

    def test_size(self):
        n = list(self.conn.execute("MATCH (n) RETURN count(n) AS n"))[0]["n"]
        e = list(self.conn.execute("MATCH ()-[r]->() RETURN count(r) AS n"))[0]["n"]
        self.assertEqual((n, e), (37, 59))

    def test_unreviewed(self):
        self.assertEqual([r["claim"] for r in self.q("unreviewed")],
                         ["C10", "C11", "C13", "C14", "C15", "C16", "C3", "C6"])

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
        self.assertEqual([(r["claim"], r["rests_on"], r["chain"]) for r in rows],
                         [("C13", "C2", "C13 → C2"),
                          ("C14", "C2", "C14 → C13 → C2"),
                          ("C15", "C2", "C15 → C14 → C13 → C2"),
                          ("C16", "C8", "C16 → C8")])

    def test_at_risk_two_wrong_roots(self):
        # C16 rests on refuted C8 directly and on replaced C2 through C15 -> C14 -> C13.
        c16 = [r for r in self.q("at_risk") if r["claim"] == "C16"][0]
        self.assertEqual(c16["all_rests_on"], ["C8", "C2"], "nearest wrong root first")

    def test_at_risk_all_chains(self):
        c16 = [r for r in self.q("at_risk") if r["claim"] == "C16"][0]
        self.assertEqual(c16["all_chains"], ["C16 → C8", "C16 → C15 → C14 → C13 → C2"], "every route, shortest first")
        c13 = [r for r in self.q("at_risk") if r["claim"] == "C13"][0]
        self.assertEqual(c13["all_chains"], ["C13 → C2"])

    def test_flagged_claims(self):
        # C12 is flagged though one reviewer confirmed it: flagged is not settled.
        self.assertEqual(rg.flagged_claims(self.conn), ["C2", "C5", "C8", "C12"])
        self.assertEqual(rg.wrong_claims(self.conn), rg.flagged_claims(self.conn), "old name still works")

    def test_sample_gives_no_cutoff_warning(self):
        self.assertFalse(rg.at_risk_cut_off(self.conn))
        for root in rg.flagged_claims(self.conn):
            self.assertFalse(rg.blast_cut_off(root, self.conn), root)

    def blast(self, root):
        return [(r["claim"], r["steps"], r["route_count"], r["routes"], r["also_rests_on"])
                for r in rg.blast(root, self.conn)]

    def test_blast_radius_c2(self):
        self.assertEqual(self.blast("C2"), [
            ("C13", 1, 1, ["C13 → C2"], []),
            ("C14", 2, 1, ["C14 → C13 → C2"], []),
            ("C15", 3, 1, ["C15 → C14 → C13 → C2"], []),
            ("C16", 4, 1, ["C16 → C15 → C14 → C13 → C2"], ["C8"])])

    def test_blast_radius_c8(self):
        self.assertEqual(self.blast("C8"), [("C16", 1, 1, ["C16 → C8"], ["C2"])])

    def test_blast_radius_c5_is_empty(self):
        # C5 was replaced by C6, but nothing rests on C5.
        self.assertEqual(self.blast("C5"), [])

    def test_blast_refuses_junk_ids(self):
        for junk in ["C3", "C99", "x", "", "C2' OR 1=1", "c2", "C2 ", "MATCH (n) DETACH DELETE n"]:
            with self.assertRaises(rg.ReviewError, msg=repr(junk)):
                rg.blast(junk, self.conn)
        n = list(self.conn.execute("MATCH (n) RETURN count(n) AS n"))[0]["n"]
        self.assertEqual(n, 37, "a refused pick changes nothing")

    def test_illustrative_claims_are_marked(self):
        rows = self.conn.execute("MATCH (c:Claim) WHERE c.illustrative RETURN c.id AS id ORDER BY id")
        self.assertEqual([r["id"] for r in rows], ["C14", "C15", "C16"])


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
        self.assertEqual(x4["chain"], "X4 → X1", "shortest chain first")

    def test_chains_up_to_ten_steps_are_followed_longer_ones_are_not(self):
        # X0 is refuted; X1..X11 each rest on the previous one. X10 is 10 steps away, X11 is 11.
        claims = [claim("X0")] + [claim(f"X{i}", depends_on=[f"X{i-1}"]) for i in range(1, 12)]
        rows = self.run_on(fixture(claims, [verdict("V1", "X0", "B", "refuted")]), "at_risk")
        found = {r["claim"] for r in rows}
        self.assertIn("X10", found)
        self.assertNotIn("X11", found)
        x10 = [r for r in rows if r["claim"] == "X10"][0]
        self.assertEqual(x10["chain"], " → ".join(f"X{i}" for i in range(10, -1, -1)))


    def chain_store(self, n):
        # C100 is refuted; C101..C(100+n) each rest on the previous one.
        claims = [claim("C100")] + [claim(f"C{100+i}", depends_on=[f"C{99+i}"]) for i in range(1, n + 1)]
        conn = build(fixture(claims, [verdict("V1", "C100", "B", "refuted")]))
        self.addCleanup(conn.close)
        return conn

    def test_twelve_step_chain_warns_cut_off(self):
        conn = self.chain_store(12)
        self.assertTrue(rg.at_risk_cut_off(conn))
        self.assertTrue(rg.blast_cut_off("C100", conn))
        self.assertNotIn("C112", {r["claim"] for r in rg.blast("C100", conn)}, "still capped at 10")

    def test_ten_step_chain_does_not_warn(self):
        conn = self.chain_store(10)
        self.assertFalse(rg.at_risk_cut_off(conn))
        self.assertFalse(rg.blast_cut_off("C100", conn))
        self.assertIn("C110", {r["claim"] for r in rg.blast("C100", conn)})

    def test_cli_prints_cutoff_warning(self):
        import subprocess
        d = tmpdir()
        claims = [claim("C100")] + [claim(f"C{100+i}", depends_on=[f"C{99+i}"]) for i in range(1, 13)]
        path, store = write_fixture(fixture(claims, [verdict("V1", "C100", "B", "refuted")]), d)
        rg.load(path, store=store, quiet=True)
        code = ("import sys, review_graph as rg; rg.STORE = sys.argv[1]; "
                "sys.argv = ['review_graph.py'] + sys.argv[2:]; rg.main()")
        for args in (["query", "at_risk"], ["blast", "C100"]):
            out = subprocess.run([sys.executable, "-c", code, store, *args], cwd=ROOT,
                                 capture_output=True, text=True, check=True).stdout
            self.assertIn(rg.CUTOFF_WARNING, out, args)
        out = subprocess.run([sys.executable, "review_graph.py", "blast", "C2"], cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout
        self.assertNotIn(rg.CUTOFF_WARNING, out, "sample store: no warning")

    def test_blast_radius_counts_converging_routes(self):
        # X4 rests on refuted X1 by three routes; they must all be listed and counted.
        data = fixture([claim("X1"), claim("X2", depends_on=["X1"]), claim("X3", depends_on=["X2"]),
                        claim("X4", depends_on=["X1", "X2", "X3"])],
                       [verdict("V1", "X1", "B", "refuted")])
        conn = build(data)
        try:
            rows = rg.run_query("blast_radius", conn, {"root": "X1"})
        finally:
            conn.close()
        x4 = [r for r in rows if r["claim"] == "X4"][0]
        self.assertEqual(x4["route_count"], 3)
        self.assertEqual(x4["routes"][0], "X4 → X1", "shortest route first")
        self.assertEqual(sorted(x4["routes"]), sorted(["X4 → X1", "X4 → X2 → X1", "X4 → X3 → X2 → X1"]))
        self.assertEqual(x4["steps"], 1)


class WriteGuards(unittest.TestCase):
    """add_claim / add_verdict refuse bad records before writing anything."""

    def setUp(self):
        self.conn = build(fixture([claim("X1"), claim("X2")], [verdict("V1", "X1", "B", "confirmed")]))
        self.addCleanup(self.conn.close)

    def count(self, pattern):
        return list(self.conn.execute(f"MATCH {pattern} RETURN count(*) AS n"))[0]["n"]

    def snapshot(self):
        return (self.count("(n)"), self.count("()-[r]->()"))

    def refused(self, fn, *args, match):
        before = self.snapshot()
        with self.assertRaisesRegex(rg.ReviewError, match):
            fn(self.conn, *args)
        self.assertEqual(self.snapshot(), before, "nothing may be written when a record is refused")

    def test_duplicate_claim_id(self):
        self.refused(rg.add_claim, claim("X1"), match="already exists")

    def test_missing_dependency(self):
        self.refused(rg.add_claim, claim("X3", depends_on=["X1", "NOPE"]), match="NOPE")

    def test_missing_replaced_claim(self):
        self.refused(rg.add_claim, claim("X3", replaces="NOPE"), match="NOPE")

    def test_missing_source(self):
        self.refused(rg.add_claim, claim("X3", sources=["S9"]), match="S9")

    def test_self_replace(self):
        self.refused(rg.add_claim, claim("X3", replaces="X3"), match="replace itself")

    def test_unknown_claim_author_is_refused(self):
        self.refused(rg.add_claim, claim("X3", by="Reviewr B"), match="no reviewer 'Reviewr B'")

    def test_unknown_verdict_reviewer_is_refused(self):
        self.refused(rg.add_verdict, verdict("V2", "X1", "Reviewr B", "refuted"), match="--new-reviewer")

    def test_verdict_on_missing_claim(self):
        self.refused(rg.add_verdict, verdict("V2", "NOPE", "B", "refuted"), match="no claim")

    def test_new_reviewer_needs_kind_and_gets_it(self):
        rg.add_verdict(self.conn, verdict("V2", "X1", "D", "refuted"), new_kind="human")
        kind = list(self.conn.execute("MATCH (r:Reviewer {name: 'D'}) RETURN r.kind AS k"))
        self.assertEqual([r["k"] for r in kind], ["human"])

    def test_good_claim_is_written(self):
        rg.add_claim(self.conn, claim("X3", depends_on=["X1"], replaces="X2", replace_reason="better"))
        self.assertEqual(self.count("(:Claim {id: 'X3'})-[:DEPENDS_ON]->(:Claim {id: 'X1'})"), 1)
        self.assertEqual(self.count("(:Claim {id: 'X3'})-[:REPLACES]->(:Claim {id: 'X2'})"), 1)


class VerdictIds(unittest.TestCase):
    def test_next_id_follows_the_highest_not_the_count(self):
        conn = build(fixture([claim("X1")], [verdict("V1", "X1", "B", "confirmed"),
                                             verdict("V5", "X1", "C", "confirmed")]))
        try:
            self.assertEqual(rg.next_verdict_id(conn), "V6")
            conn.execute("MATCH (v:Verdict {id: 'V1'}) DETACH DELETE v")
            self.assertEqual(rg.next_verdict_id(conn), "V6", "count+1 would give V2 here, or collide")
        finally:
            conn.close()

    def test_first_id(self):
        conn = build(fixture([claim("X1")], []))
        try:
            self.assertEqual(rg.next_verdict_id(conn), "V1")
        finally:
            conn.close()


class SafeLoad(unittest.TestCase):
    """load() validates the whole record and only replaces the store when the build succeeds."""

    def good_store(self):
        path, store = write_fixture(fixture([claim("X1")], [verdict("V1", "X1", "B", "confirmed")]))
        rg.load(path, store=store, quiet=True)
        return os.path.dirname(path), store

    def claim_ids(self, store):
        conn = rg.connect(read_only=True, store=store)
        try:
            return sorted(r["id"] for r in conn.execute("MATCH (c:Claim) RETURN c.id AS id"))
        finally:
            conn.close()

    def test_bad_record_leaves_old_store_untouched(self):
        d, store = self.good_store()
        bad = [fixture([claim("Y1"), claim("Y1")], []),                          # duplicate ID
               fixture([claim("Y1", depends_on=["NOPE"])], []),                  # dangling dependency
               fixture([claim("Y1", by="Nobody")], []),                          # unknown author
               fixture([claim("Y1")], [verdict("V1", "Y1", "Nobody", "refuted")]),  # unknown reviewer
               fixture([claim("Y1", replaces="Y1")], [])]                        # self-replace
        for data in bad:
            path, _ = write_fixture(data, tmpdir())
            with self.assertRaises(rg.ReviewError):
                rg.load(path, store=store, quiet=True)
            self.assertEqual(self.claim_ids(store), ["X1"])

    def test_failure_during_build_leaves_old_store_untouched(self):
        d, store = self.good_store()
        data = fixture([claim("Y1")], [{**verdict("V1", "Y1", "B", "confirmed"), "outcome": "maybe"}])
        path, _ = write_fixture(data, tmpdir())
        with self.assertRaises(rg.ReviewError):  # caught inside the build, after writes began
            rg.load(path, store=store, quiet=True)
        self.assertEqual(self.claim_ids(store), ["X1"])
        self.assertEqual(os.listdir(os.path.dirname(store)), ["t.rl"], "no temp files left behind")

    def test_successful_load_replaces_store_and_cleans_up(self):
        d, store = self.good_store()
        path, _ = write_fixture(fixture([claim("Y1"), claim("Y2")], []), tmpdir())
        rg.load(path, store=store, quiet=True)
        self.assertEqual(self.claim_ids(store), ["Y1", "Y2"])
        self.assertEqual(os.listdir(os.path.dirname(store)), ["t.rl"], "no temp files left behind")


if __name__ == "__main__":
    unittest.main()
