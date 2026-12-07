// Each reviewer's checks, and whether they checked their own claim.
MATCH (r:Reviewer)-[:GAVE]->(v:Verdict)-[:CHECKED]->(c:Claim)
OPTIONAL MATCH (author:Reviewer)-[:MADE]->(c)
RETURN r.name AS reviewer, c.id AS claim, v.outcome AS outcome,
       author.name AS made_by, author = r AS self_check
ORDER BY reviewer, claim
LIMIT 200;
