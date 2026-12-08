// Generated from ../cypher/*.cypher by tools/build_demo.py (the same queries the Python tool runs).
export const QUERIES = {
 "unreviewed": {
  "explain": "Claims with no independent check: nobody other than the claim's author has given a verdict. Self-checks do not count. Replaced claims are skipped.",
  "cypher": "MATCH (author:Reviewer)-[:MADE]->(c:Claim)\nWHERE NOT (c)<-[:REPLACES]-(:Claim)\nOPTIONAL MATCH (other:Reviewer)-[:GAVE]->(:Verdict)-[:CHECKED]->(c)\nWHERE other <> author\nWITH c, author, count(other) AS independent\nWHERE independent = 0\nOPTIONAL MATCH (author)-[:GAVE]->(selfv:Verdict)-[:CHECKED]->(c)\nRETURN c.id AS claim, c.label AS label, author.name AS made_by,\n       count(selfv) > 0 AS self_checked_only, c.text AS text\nORDER BY claim\nLIMIT 100;"
 },
 "disagreements": {
  "explain": "Claims where two different reviewers gave different verdicts. One reviewer changing their own verdict is not a disagreement.",
  "cypher": "MATCH (r1:Reviewer)-[:GAVE]->(v1:Verdict)-[:CHECKED]->(c:Claim)<-[:CHECKED]-(v2:Verdict)<-[:GAVE]-(r2:Reviewer)\nWHERE r1 <> r2 AND v1.outcome <> v2.outcome\nWITH DISTINCT c\nMATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c)\nWITH c, collect(DISTINCT v.outcome) AS outcomes,\n     collect(r.name + ': ' + v.outcome + ' (' + coalesce(v.note, '') + ')') AS verdicts\nRETURN c.id AS claim, c.text AS text, outcomes, verdicts\nORDER BY claim\nLIMIT 100;"
 },
 "who_checked_what": {
  "explain": "Each reviewer's checks, and whether they checked their own claim.",
  "cypher": "MATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c:Claim)\nOPTIONAL MATCH (author:Reviewer)-[:MADE]->(c)\nRETURN r.name AS reviewer, c.id AS claim, v.outcome AS outcome,\n       author.name AS made_by, author = r AS self_check\nORDER BY reviewer, claim\nLIMIT 200;"
 },
 "replaced": {
  "explain": "Replaced claims: what replaced them, why, and any refuting verdict. Direction: the newer claim points at the older one, (new)-[:REPLACES]->(old). A row with old_claim C2 and new_claim C3 means C2 was replaced by C3.",
  "cypher": "MATCH (newer:Claim)-[rep:REPLACES]->(older:Claim)\nOPTIONAL MATCH (r:Reviewer)-[:GAVE]->(v:Verdict {outcome: 'refuted'})-[:CHECKED]->(older)\nRETURN older.id AS old_claim, older.text AS old_text,\n       newer.id AS new_claim, newer.text AS new_text,\n       coalesce(rep.reason, '') AS reason,\n       collect(r.name + ': ' + coalesce(v.note, '')) AS refuted_by\nORDER BY old_claim\nLIMIT 100;"
 },
 "at_risk": {
  "explain": "Claims that rest, directly or through a chain of up to 10 steps, on a claim that was refuted or replaced. These need re-checking. One row per claim: the shortest chain as a readable path (\"→\" means \"rests on\"), every route in all_chains (shortest first), and every bad claim it rests on. Chains longer than 10 steps are not followed, and nothing signals that.",
  "cypher": "MATCH (bad:Claim)\nWHERE (bad)<-[:REPLACES]-(:Claim)\n   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})\nMATCH path = (c:Claim)-[:DEPENDS_ON*1..10]->(bad)\nWITH c, bad, path\nORDER BY length(path), bad.id\nWITH c, collect(DISTINCT bad.id) AS bad_ids,\n     collect(reduce(s = c.id, n IN tail(nodes(path)) | s + ' → ' + n.id)) AS chains\nRETURN c.id AS claim, c.text AS text, bad_ids[0] AS rests_on,\n       bad_ids AS all_rests_on, chains[0] AS chain, chains AS all_chains\nORDER BY claim\nLIMIT 100;"
 },
 "blast_radius": {
  "explain": "Blast radius: pick one wrong claim (refuted or replaced) and see every claim that rests on it, directly or through a chain of up to 10 steps. Each route reads left to right, \"→\" meaning \"rests on\". route_count > 1 means several routes converge on the same claim; also_rests_on lists other wrong claims it rests on too. Chains longer than 10 steps are not followed, and nothing signals that. $root is the chosen claim's ID.",
  "cypher": "MATCH (root:Claim {id: $root})\nMATCH path = (c:Claim)-[:DEPENDS_ON*1..10]->(root)\nWITH root, c, path\nORDER BY length(path)\nWITH root, c, min(length(path)) AS steps,\n     collect(reduce(s = c.id, n IN tail(nodes(path)) | s + ' → ' + n.id)) AS routes\nOPTIONAL MATCH (c)-[:DEPENDS_ON*1..10]->(other:Claim)\nWHERE other <> root\n  AND ((other)<-[:REPLACES]-(:Claim) OR (other)<-[:CHECKED]-(:Verdict {outcome: 'refuted'}))\nWITH c, steps, routes, collect(DISTINCT other.id) AS also_rests_on\nRETURN c.id AS claim, c.text AS text, steps, size(routes) AS route_count, routes, also_rests_on\nORDER BY steps, claim\nLIMIT 100;"
 },
 "wrong_claims": {
  "explain": "Wrong claims: refuted by at least one verdict, or replaced by a newer claim. Used to fill the blast-radius picker.",
  "cypher": "MATCH (bad:Claim)\nWHERE (bad)<-[:REPLACES]-(:Claim)\n   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})\nRETURN DISTINCT bad.id AS id\nORDER BY id;"
 }
};
