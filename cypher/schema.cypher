// Schema for the review graph. Run once on a new store.
// Nodes:  Claim, Verdict, Reviewer, Source
// Edges:  (Reviewer)-[:MADE]->(Claim)
//         (Reviewer)-[:GAVE]->(Verdict)-[:CHECKED]->(Claim)
//         (Source)-[:SUPPORTS]->(Claim)
//         (Claim)-[:REPLACES]->(Claim)      newer claim replaces older one
//         (Claim)-[:DEPENDS_ON]->(Claim)    claim rests on another claim
// Claim.label is one of: verified | reported | inferred | unknown
// Claim.illustrative is true for sample claims written only for the demo
// Verdict.outcome is one of: confirmed | refuted | unclear
CREATE CONSTRAINT claim_id IF NOT EXISTS FOR (c:Claim) REQUIRE c.id IS UNIQUE;
CREATE CONSTRAINT verdict_id IF NOT EXISTS FOR (v:Verdict) REQUIRE v.id IS UNIQUE;
CREATE CONSTRAINT reviewer_name IF NOT EXISTS FOR (r:Reviewer) REQUIRE r.name IS UNIQUE;
CREATE CONSTRAINT source_id IF NOT EXISTS FOR (s:Source) REQUIRE s.id IS UNIQUE;
