// Claims that rest, directly or through a chain, on a claim that was
// refuted or replaced. These need re-checking.
MATCH (bad:Claim)
WHERE (bad)<-[:REPLACES]-(:Claim)
   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})
MATCH path = (c:Claim)-[:DEPENDS_ON*1..5]->(bad)
RETURN c.id AS claim, c.text AS text, bad.id AS rests_on,
       [n IN nodes(path) | n.id] AS chain
ORDER BY claim
LIMIT 100;
