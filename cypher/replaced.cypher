// Replaced claims: what replaced them, and the verdict that drove it.
MATCH (newer:Claim)-[:REPLACES]->(older:Claim)
OPTIONAL MATCH (r:Reviewer)-[:GAVE]->(v:Verdict {outcome: 'refuted'})-[:CHECKED]->(older)
RETURN older.id AS old_claim, older.text AS old_text,
       newer.id AS new_claim, newer.text AS new_text,
       collect(r.name + ': ' + v.note) AS refuted_by
ORDER BY old_claim
LIMIT 100;
