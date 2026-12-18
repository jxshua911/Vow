-- Make the existing goal evidence store usable as private, user-recorded progress history.
ALTER TABLE public.goal_evidence
  ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES public.milestones(id) ON DELETE SET NULL;

-- Multiple activities of the same kind can happen on the same day.
ALTER TABLE public.goal_evidence
  DROP CONSTRAINT IF EXISTS goal_evidence_goal_id_source_evidence_type_observed_at_key;

CREATE INDEX IF NOT EXISTS goal_evidence_goal_observed_idx
  ON public.goal_evidence(goal_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS goal_evidence_milestone_idx
  ON public.goal_evidence(milestone_id) WHERE milestone_id IS NOT NULL;

-- Evidence must belong to a goal owned by the caller. A linked milestone must
-- belong to that same goal; user_id alone is not a sufficient ownership check.
DROP POLICY IF EXISTS "Users can read their own goal evidence" ON public.goal_evidence;
CREATE POLICY "Users can read their own goal evidence"
ON public.goal_evidence FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.goals g
    WHERE g.id = goal_evidence.goal_id AND g.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Users can create their own goal evidence" ON public.goal_evidence;
CREATE POLICY "Users can create their own goal evidence"
ON public.goal_evidence FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.goals g
    WHERE g.id = goal_evidence.goal_id AND g.user_id = (SELECT auth.uid())
  )
  AND (
    milestone_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.milestones m
      WHERE m.id = goal_evidence.milestone_id
        AND m.goal_id = goal_evidence.goal_id
    )
  )
);

DROP POLICY IF EXISTS "Users can update their own goal evidence" ON public.goal_evidence;
CREATE POLICY "Users can update their own goal evidence"
ON public.goal_evidence FOR UPDATE TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.goals g
    WHERE g.id = goal_evidence.goal_id AND g.user_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.goals g
    WHERE g.id = goal_evidence.goal_id AND g.user_id = (SELECT auth.uid())
  )
  AND (
    milestone_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.milestones m
      WHERE m.id = goal_evidence.milestone_id
        AND m.goal_id = goal_evidence.goal_id
    )
  )
);

DROP POLICY IF EXISTS "Users can delete their own goal evidence" ON public.goal_evidence;
CREATE POLICY "Users can delete their own goal evidence"
ON public.goal_evidence FOR DELETE TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.goals g
    WHERE g.id = goal_evidence.goal_id AND g.user_id = (SELECT auth.uid())
  )
);
