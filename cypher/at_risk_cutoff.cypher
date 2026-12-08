// Cut-off check for At risk: true if some chain of exactly 10 steps ends on a
// claim that itself rests on something more, so a flagged claim further along
// could have been missed. Errs on the side of warning.
MATCH (c:Claim)-[:DEPENDS_ON*10..10]->(x:Claim)
WHERE (x)-[:DEPENDS_ON]->(:Claim)
RETURN count(*) > 0 AS cut_off;
