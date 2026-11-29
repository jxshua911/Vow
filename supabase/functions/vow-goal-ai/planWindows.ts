export type PlanWeekWindow = { startWeek: number; endWeek: number };

export type WindowedPlan<T extends Record<string, unknown>> = {
  window: PlanWeekWindow;
  plan: T;
};

const MAX_WEEKS_PER_WINDOW = 8;
const MAX_SESSIONS_PER_WINDOW = 32;

/** Keep each AI response bounded by both duration and selected-day count. */
export function createPlanWeekWindows(durationWeeks: number, selectedDayCount: number): PlanWeekWindow[] {
  if (!Number.isInteger(durationWeeks) || durationWeeks < 1 || durationWeeks > 52) {
    throw new RangeError('durationWeeks must be an integer from 1 to 52');
  }
  if (!Number.isInteger(selectedDayCount) || selectedDayCount < 1 || selectedDayCount > 7) {
    throw new RangeError('selectedDayCount must be an integer from 1 to 7');
  }

  const weeksPerWindow = Math.max(
    1,
    Math.min(MAX_WEEKS_PER_WINDOW, Math.floor(MAX_SESSIONS_PER_WINDOW / selectedDayCount)),
  );
  const windows: PlanWeekWindow[] = [];
  for (let startWeek = 1; startWeek <= durationWeeks; startWeek += weeksPerWindow) {
    windows.push({ startWeek, endWeek: Math.min(durationWeeks, startWeek + weeksPerWindow - 1) });
  }
  return windows;
}

/** Merge locally numbered session windows into the outline's global week numbers. */
export function mergePlanWindows<T extends Record<string, unknown>>(
  outline: T,
  generatedWindows: WindowedPlan<Record<string, unknown>>[],
  durationWeeks: number,
): T {
  const ordered = [...generatedWindows].sort((a, b) => a.window.startWeek - b.window.startWeek);
  const weeklyTemplates: Array<Record<string, unknown>> = [];
  let nextWeek = 1;

  for (const { window, plan } of ordered) {
    if (window.startWeek !== nextWeek || window.endWeek < window.startWeek || window.endWeek > durationWeeks) {
      throw new Error('PLAN_WINDOW_RANGE_INVALID');
    }
    const localWeekCount = window.endWeek - window.startWeek + 1;
    const localTemplates = Array.isArray(plan.weekly_session_templates)
      ? plan.weekly_session_templates as Array<Record<string, unknown>>
      : [];
    const localWeeks = localTemplates.map((item) => Number(item.week)).sort((a, b) => a - b);
    if (localWeeks.length !== localWeekCount || localWeeks.some((week, index) => week !== index + 1)) {
      throw new Error('PLAN_WINDOW_SESSIONS_INCOMPLETE');
    }
    weeklyTemplates.push(...localTemplates.map((item) => ({
      ...item,
      week: Number(item.week) + window.startWeek - 1,
    })));
    nextWeek = window.endWeek + 1;
  }

  if (nextWeek !== durationWeeks + 1) throw new Error('PLAN_WINDOW_COVERAGE_INCOMPLETE');
  const firstPlan = ordered[0]?.plan;
  return {
    ...outline,
    weekly_session_templates: weeklyTemplates,
    session_templates: Array.isArray(firstPlan?.session_templates)
      ? firstPlan.session_templates
      : outline.session_templates,
  };
}
