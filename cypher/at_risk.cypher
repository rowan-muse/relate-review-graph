// Claims that rest, directly or through a chain, on a claim that was
// refuted or replaced. These need re-checking. One row per claim,
// showing the shortest chain and every bad claim it rests on.
MATCH (bad:Claim)
WHERE (bad)<-[:REPLACES]-(:Claim)
   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})
MATCH path = (c:Claim)-[:DEPENDS_ON*1..5]->(bad)
WITH c, bad, path
ORDER BY length(path)
WITH c, collect(DISTINCT bad.id) AS bad_ids,
     collect([n IN nodes(path) | n.id]) AS chains
RETURN c.id AS claim, c.text AS text, bad_ids[0] AS rests_on,
       bad_ids AS all_rests_on, chains[0] AS chain
ORDER BY claim
LIMIT 100;
