// Generated from ../cypher/*.cypher (the same queries the Python tool runs).
export const QUERIES = {
 "unreviewed": {
  "explain": "Claims with no independent check: nobody other than the claim's author has given a verdict. Self-checks do not count. Replaced claims are skipped.",
  "cypher": "MATCH (author:Reviewer)-[:MADE]->(c:Claim)\nWHERE NOT (c)<-[:REPLACES]-(:Claim)\nOPTIONAL MATCH (other:Reviewer)-[:GAVE]->(:Verdict)-[:CHECKED]->(c)\nWHERE other <> author\nWITH c, author, count(other) AS independent\nWHERE independent = 0\nOPTIONAL MATCH (author)-[:GAVE]->(selfv:Verdict)-[:CHECKED]->(c)\nRETURN c.id AS claim, c.label AS label, author.name AS made_by,\n       count(selfv) > 0 AS self_checked_only, c.text AS text\nORDER BY claim\nLIMIT 100;"
 },
 "disagreements": {
  "explain": "Claims where reviewers gave different verdicts.",
  "cypher": "MATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c:Claim)\nWITH c, collect(DISTINCT v.outcome) AS outcomes,\n     collect(r.name + ': ' + v.outcome + ' (' + v.note + ')') AS verdicts\nWHERE size(outcomes) > 1\nRETURN c.id AS claim, c.text AS text, outcomes, verdicts\nORDER BY claim\nLIMIT 100;"
 },
 "who_checked_what": {
  "explain": "Each reviewer's checks, and whether they checked their own claim.",
  "cypher": "MATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c:Claim)\nOPTIONAL MATCH (author:Reviewer)-[:MADE]->(c)\nRETURN r.name AS reviewer, c.id AS claim, v.outcome AS outcome,\n       author.name AS made_by, author = r AS self_check\nORDER BY reviewer, claim\nLIMIT 200;"
 },
 "replaced": {
  "explain": "Replaced claims: what replaced them, and the verdict that drove it.",
  "cypher": "MATCH (newer:Claim)-[:REPLACES]->(older:Claim)\nOPTIONAL MATCH (r:Reviewer)-[:GAVE]->(v:Verdict {outcome: 'refuted'})-[:CHECKED]->(older)\nRETURN older.id AS old_claim, older.text AS old_text,\n       newer.id AS new_claim, newer.text AS new_text,\n       collect(r.name + ': ' + v.note) AS refuted_by\nORDER BY old_claim\nLIMIT 100;"
 },
 "at_risk": {
  "explain": "Claims that rest, directly or through a chain, on a claim that was refuted or replaced. These need re-checking.",
  "cypher": "MATCH (bad:Claim)\nWHERE (bad)<-[:REPLACES]-(:Claim)\n   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})\nMATCH path = (c:Claim)-[:DEPENDS_ON*1..5]->(bad)\nRETURN c.id AS claim, c.text AS text, bad.id AS rests_on,\n       [n IN nodes(path) | n.id] AS chain\nORDER BY claim\nLIMIT 100;"
 }
};
