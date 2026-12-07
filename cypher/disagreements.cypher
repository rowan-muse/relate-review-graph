// Claims where two different reviewers gave different verdicts.
// One reviewer changing their own verdict is not a disagreement.
MATCH (r1:Reviewer)-[:GAVE]->(v1:Verdict)-[:CHECKED]->(c:Claim)<-[:CHECKED]-(v2:Verdict)<-[:GAVE]-(r2:Reviewer)
WHERE r1 <> r2 AND v1.outcome <> v2.outcome
WITH DISTINCT c
MATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c)
WITH c, collect(DISTINCT v.outcome) AS outcomes,
     collect(r.name + ': ' + v.outcome + ' (' + coalesce(v.note, '') + ')') AS verdicts
RETURN c.id AS claim, c.text AS text, outcomes, verdicts
ORDER BY claim
LIMIT 100;
