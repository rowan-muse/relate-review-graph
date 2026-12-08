// Claims that rest, directly or through a chain of up to 10 steps, on a
// flagged claim (refuted by at least one reviewer, or replaced). These need re-checking. One row per
// claim: the shortest chain as a readable path ("→" means "rests on"), every
// route in all_chains (shortest first), and every flagged claim it rests on.
// Chains longer than 10 steps are not followed; the page and the command line
// warn when a chain reaches that limit (see at_risk_cutoff).
MATCH (bad:Claim)
WHERE (bad)<-[:REPLACES]-(:Claim)
   OR (bad)<-[:CHECKED]-(:Verdict {outcome: 'refuted'})
MATCH path = (c:Claim)-[:DEPENDS_ON*1..10]->(bad)
WITH c, bad, path
ORDER BY length(path), bad.id
WITH c, collect(DISTINCT bad.id) AS bad_ids,
     collect(reduce(s = c.id, n IN tail(nodes(path)) | s + ' → ' + n.id)) AS chains
RETURN c.id AS claim, c.text AS text, bad_ids[0] AS rests_on,
       bad_ids AS all_rests_on, chains[0] AS chain, chains AS all_chains
ORDER BY claim
LIMIT 100;
