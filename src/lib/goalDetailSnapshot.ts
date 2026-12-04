type QueryResult<T> = {
  data: T | null;
  error: unknown | null;
};

type GoalDetailQueryResults<TGoal, TMilestone, TSession> = {
  goal: QueryResult<TGoal>;
  milestones: QueryResult<TMilestone[]>;
  sessions: QueryResult<TSession[]>;
};

type GoalDetailCache<TGoal, TMilestone, TSession> = {
  goal: TGoal | null;
  milestones: TMilestone[];
  sessions: TSession[];
};

export function resolveGoalDetailSnapshot<TGoal, TMilestone, TSession>(
  remote: GoalDetailQueryResults<TGoal, TMilestone, TSession>,
  cached: GoalDetailCache<TGoal, TMilestone, TSession>,
) {
  const loadFailed = Boolean(remote.goal.error || remote.milestones.error || remote.sessions.error);
  const goalMissing = !remote.goal.error && !remote.goal.data;

  return {
    goal: goalMissing ? null : remote.goal.error ? cached.goal : remote.goal.data,
    milestones: remote.milestones.error ? cached.milestones : remote.milestones.data || [],
    sessions: remote.sessions.error ? cached.sessions : remote.sessions.data || [],
    readOnly: loadFailed || goalMissing,
    error: loadFailed
      ? 'Some saved goal data could not be refreshed. This view is read-only until you reconnect and refresh.'
      : goalMissing
        ? 'This goal could not be found. Refresh to check its latest status.'
        : null,
  };
}
