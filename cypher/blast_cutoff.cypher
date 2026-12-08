// Cut-off check for Blast radius: true if a claim 10 steps from the chosen
// flagged claim has something else resting on it, so claims 11 or more steps
// away could have been missed. $root is the chosen claim's ID.
MATCH (c:Claim)-[:DEPENDS_ON*10..10]->(root:Claim {id: $root})
WHERE (:Claim)-[:DEPENDS_ON]->(c)
RETURN count(*) > 0 AS cut_off;
