// Replaced claims: what replaced them, why, and any refuting verdict.
// Direction: the newer claim points at the older one, (new)-[:REPLACES]->(old).
// A row with old_claim C2 and new_claim C3 means C2 was replaced by C3.
MATCH (newer:Claim)-[rep:REPLACES]->(older:Claim)
OPTIONAL MATCH (r:Reviewer)-[:GAVE]->(v:Verdict {outcome: 'refuted'})-[:CHECKED]->(older)
RETURN older.id AS old_claim, older.text AS old_text,
       newer.id AS new_claim, newer.text AS new_text,
       coalesce(rep.reason, '') AS reason,
       collect(r.name + ': ' + coalesce(v.note, '')) AS refuted_by
ORDER BY old_claim
LIMIT 100;
