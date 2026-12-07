// Replaced claims: what replaced them, why, and any refuting verdict.
MATCH (newer:Claim)-[rep:REPLACES]->(older:Claim)
OPTIONAL MATCH (r:Reviewer)-[:GAVE]->(v:Verdict {outcome: 'refuted'})-[:CHECKED]->(older)
RETURN older.id AS old_claim, older.text AS old_text,
       newer.id AS new_claim, newer.text AS new_text,
       coalesce(rep.reason, '') AS reason,
       collect(r.name + ': ' + coalesce(v.note, '')) AS refuted_by
ORDER BY old_claim
LIMIT 100;
