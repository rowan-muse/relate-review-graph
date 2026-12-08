// Wrong claims: refuted by at least one verdict, or replaced by a newer claim.
// Used to fill the blast-radius picker.
MATCH (bad:Claim)
WHERE (bad)<-[:REPLACES]-(:Claim)
   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})
RETURN DISTINCT bad.id AS id
ORDER BY id;
