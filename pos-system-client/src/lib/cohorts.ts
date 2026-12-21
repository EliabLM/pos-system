const LISTED_COHORTS = 6;
const COLUMNS = 6;

interface CohortMonth {
  calendarMonth: string;
  retentionRate: number;
}

interface Cohort<Month extends CohortMonth> {
  cohortMonth: string;
  retentionByMonth: readonly Month[];
}

const elapsed = <Month extends CohortMonth>(cohort: Cohort<Month>, thisMonth: string): Month[] =>
  cohort.retentionByMonth.slice(0, COLUMNS).filter((month) => month.calendarMonth <= thisMonth);

export function chartCohort<Month extends CohortMonth>(cohorts: readonly Cohort<Month>[], thisMonth: string) {
  const longest = cohorts.slice(0, LISTED_COHORTS).at(-1);
  return longest && { cohortMonth: longest.cohortMonth, months: elapsed(longest, thisMonth) };
}

export function cohortColumns<Month extends CohortMonth>(cohort: Cohort<Month>, thisMonth: string) {
  const past = elapsed(cohort, thisMonth).length;
  return cohort.retentionByMonth
    .slice(0, COLUMNS)
    .map((month, index) => ({ ...month, retentionRate: index < past ? month.retentionRate : null }));
}
