// Claims with no independent check: nobody other than the claim's author
// has given a verdict. Self-checks do not count. Replaced claims are skipped.
MATCH (author:Reviewer)-[:MADE]->(c:Claim)
WHERE NOT (c)<-[:REPLACES]-(:Claim)
OPTIONAL MATCH (other:Reviewer)-[:GAVE]->(:Verdict)-[:CHECKED]->(c)
WHERE other <> author
WITH c, author, count(other) AS independent
WHERE independent = 0
OPTIONAL MATCH (author)-[:GAVE]->(selfv:Verdict)-[:CHECKED]->(c)
RETURN c.id AS claim, c.label AS label, author.name AS made_by,
       count(selfv) > 0 AS self_checked_only, c.text AS text
ORDER BY claim
LIMIT 100;
