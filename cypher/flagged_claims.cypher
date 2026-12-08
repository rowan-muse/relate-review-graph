// Flagged claims: refuted by at least one reviewer, or replaced by a newer claim.
// Flagged is not the same as settled wrong: C12 has one confirming and one
// refuting verdict, and is flagged. Used to fill the blast-radius picker.
MATCH (bad:Claim)
WHERE (bad)<-[:REPLACES]-(:Claim)
   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})
RETURN DISTINCT bad.id AS id
ORDER BY id;
