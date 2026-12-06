-- Roadmap progress must stay separate from exam progress. Existing rows that were derived only
-- from exam submissions are removed; rows with practice submissions (or retained rows with no
-- submissions left after a reset) are kept.
DELETE FROM roadmap_progress rp
WHERE EXISTS (
  SELECT 1 FROM practice_submissions s
  JOIN roadmap_problems item ON item.id = rp.roadmap_problem_id
  WHERE s.user_id = rp.student_id AND s.problem_id = item.problem_id AND s.exam_id IS NOT NULL
)
AND NOT EXISTS (
  SELECT 1 FROM practice_submissions s
  JOIN roadmap_problems item ON item.id = rp.roadmap_problem_id
  WHERE s.user_id = rp.student_id AND s.problem_id = item.problem_id AND s.exam_id IS NULL
);
