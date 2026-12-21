-- Protect the original timeline used for Momentum Reward eligibility from
-- direct client updates to the goals table.
DROP TRIGGER IF EXISTS vow_capture_goal_plan_baseline ON public.goals;
CREATE TRIGGER vow_capture_goal_plan_baseline
BEFORE INSERT OR UPDATE OF status, plan_generated_at, start_date, deadline, completed_at, original_start_date, original_deadline
ON public.goals
FOR EACH ROW EXECUTE FUNCTION public.vow_capture_goal_plan_baseline();

NOTIFY pgrst, 'reload schema';
