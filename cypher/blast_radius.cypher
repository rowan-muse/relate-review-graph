// Blast radius: pick one flagged claim (refuted or replaced) and see every claim
// that rests on it, directly or through a chain of up to 10 steps. Each route
// reads left to right, "→" meaning "rests on". route_count > 1 means several
// routes converge on the same claim; also_rests_on lists other flagged claims it
// rests on too. Chains longer than 10 steps are not followed; a warning shows
// when one reaches that limit (see blast_cutoff). $root is the chosen claim's ID.
MATCH (root:Claim {id: $root})
MATCH path = (c:Claim)-[:DEPENDS_ON*1..10]->(root)
WITH root, c, path
ORDER BY length(path)
WITH root, c, min(length(path)) AS steps,
     collect(reduce(s = c.id, n IN tail(nodes(path)) | s + ' → ' + n.id)) AS routes
OPTIONAL MATCH (c)-[:DEPENDS_ON*1..10]->(other:Claim)
WHERE other <> root
  AND ((other)<-[:REPLACES]-(:Claim) OR (other)<-[:CHECKED]-(:Verdict {outcome: 'refuted'}))
WITH c, steps, routes, collect(DISTINCT other.id) AS also_rests_on
RETURN c.id AS claim, c.text AS text, steps, size(routes) AS route_count, routes, also_rests_on
ORDER BY steps, claim
LIMIT 100;
