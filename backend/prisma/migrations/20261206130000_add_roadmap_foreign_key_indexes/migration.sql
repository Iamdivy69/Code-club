-- Foreign-key lookups and cascade deletes key on these columns; PostgreSQL does not create an
-- index for the child side of a foreign key automatically.
CREATE INDEX "roadmap_problems_problem_id_idx" ON "roadmap_problems"("problem_id");
CREATE INDEX "roadmap_progress_roadmap_problem_id_idx" ON "roadmap_progress"("roadmap_problem_id");
