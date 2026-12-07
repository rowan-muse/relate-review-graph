// Claims where reviewers gave different verdicts.
MATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c:Claim)
WITH c, collect(DISTINCT v.outcome) AS outcomes,
     collect(r.name + ': ' + v.outcome + ' (' + v.note + ')') AS verdicts
WHERE size(outcomes) > 1
RETURN c.id AS claim, c.text AS text, outcomes, verdicts
ORDER BY claim
LIMIT 100;
