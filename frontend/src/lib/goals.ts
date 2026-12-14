import type {
  ApiGoal,
  ApiGoalOperation,
  ApiSavingsBalanceCheck,
} from "@/types/api-contracts";
import type {
  Goal,
  GoalOperation,
  SavingsBalanceCheck,
  SavingsBreakdown,
  SavingsBreakdownSegment,
} from "@/types/goal";
import { getDateOnlyInTimeZone, parseDateOnlyParts } from "@/lib/date-only";

const BREAKDOWN_GOAL_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
const OTHER_GOALS_COLOR = "var(--chart-6)";
const UNASSIGNED_SAVINGS_COLOR = "var(--chart-7)";

export function mapGoal(value: ApiGoal): Goal {
  return {
    id: value.id,
    workspaceId: value.workspace_id,
    name: value.name,
    targetAmount: value.target_amount,
    initialAmount: value.initial_amount,
    currency: value.currency,
    targetDate: value.target_date,
    planStartMonth: value.plan_start_month,
    archivedAt: value.archived_at,
    currentAmount: value.current_amount,
    remainingAmount: value.remaining_amount,
    progressPercentage: value.progress_percentage,
    remainingMonths: value.remaining_months,
    recommendedMonthlyAmount: value.recommended_monthly_amount,
    status: value.status,
    operations: value.operations?.map(mapGoalOperation),
    createdAt: value.created_at,
    updatedAt: value.updated_at,
  };
}

export function mapSavingsBalanceCheck(
  value: ApiSavingsBalanceCheck,
): SavingsBalanceCheck {
  return {
    currency: value.currency,
    poolTotal: value.pool_total,
    completedCount: value.completed_count,
    completedTotal: value.completed_total,
    excludedOtherCurrencyCount: value.excluded_other_currency_count,
    actualBalance: value.actual_balance,
    poolTotalAtCheck: value.pool_total_at_check,
    checkedAt: value.checked_at,
    difference: value.difference,
    state: value.state,
  };
}

export function buildSavingsBreakdown(
  goals: Goal[],
  balanceCheck: SavingsBalanceCheck | null,
): SavingsBreakdown {
  const currency =
    balanceCheck?.currency ??
    goals.find((goal) => !goal.archivedAt)?.currency ??
    "";

  const fundedGoals = goals
    .filter(
      (goal) =>
        !goal.archivedAt &&
        (!currency || goal.currency === currency) &&
        goal.currentAmount > 0,
    )
    .sort(
      (a, b) =>
        b.currentAmount - a.currentAmount || a.name.localeCompare(b.name),
    );

  const rawSegments: Array<Omit<SavingsBreakdownSegment, "percentage">> = [];
  const topGoals = fundedGoals.slice(0, 5);
  topGoals.forEach((goal, index) => {
    rawSegments.push({
      key: `goal-${goal.id}`,
      kind: "goal",
      goalId: goal.id,
      name: goal.name,
      amount: goal.currentAmount,
      color: BREAKDOWN_GOAL_COLORS[index] ?? OTHER_GOALS_COLOR,
    });
  });

  const otherGoals = fundedGoals.slice(5);
  if (otherGoals.length > 0) {
    const otherCents = otherGoals.reduce(
      (sum, goal) => sum + Math.round(goal.currentAmount * 100),
      0,
    );
    if (otherCents > 0) {
      rawSegments.push({
        key: "other-goals",
        kind: "other",
        otherCount: otherGoals.length,
        amount: Number((otherCents / 100).toFixed(2)),
        color: OTHER_GOALS_COLOR,
      });
    }
  }

  if (
    balanceCheck?.state === "unassigned" &&
    balanceCheck.difference !== null &&
    balanceCheck.difference > 0
  ) {
    rawSegments.push({
      key: "unassigned",
      kind: "unassigned",
      amount: balanceCheck.difference,
      color: UNASSIGNED_SAVINGS_COLOR,
    });
  }

  const totalCents = rawSegments.reduce(
    (sum, segment) => sum + Math.round(segment.amount * 100),
    0,
  );
  const totalAmount = Number((totalCents / 100).toFixed(2));
  const segments: SavingsBreakdownSegment[] = rawSegments.map((segment) => ({
    ...segment,
    percentage:
      totalCents > 0
        ? Number(
            ((Math.round(segment.amount * 100) / totalCents) * 100).toFixed(2),
          )
        : 0,
  }));

  return {
    currency,
    totalAmount,
    segments,
    showBar: segments.length >= 2 && totalCents > 0,
  };
}

function mapGoalOperation(value: ApiGoalOperation): GoalOperation {
  return {
    id: value.id,
    goalId: value.goal_id,
    type: value.type,
    amount: value.amount,
    date: value.date,
    note: value.note,
    createdAt: value.created_at,
    updatedAt: value.updated_at,
  };
}

export function todayInTimeZone(timeZone: string, now = new Date()): string {
  return getDateOnlyInTimeZone(now, timeZone);
}

export function addMonthsClamped(date: string, months: number): string {
  const [year, month, day] = requireDateOnlyParts(date);
  const targetFirst = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return dateParts(
    targetFirst.getUTCFullYear(),
    targetFirst.getUTCMonth() + 1,
    Math.min(day, lastDay),
  );
}

export function monthsUntilDate(today: string, target: string): number {
  const [ty, tm] = requireDateOnlyParts(today);
  const [yy, ym] = requireDateOnlyParts(target);
  let months = (yy - ty) * 12 + ym - tm;
  if (addMonthsClamped(today, months) < target) months += 1;
  return Math.min(120, Math.max(1, months));
}

export function previewMonthlyAmount(input: {
  targetAmountCents: number;
  initialAmountCents: number;
  today: string;
  targetDate: string;
  includeCurrentMonth: boolean;
}): { months: number; monthlyAmountCents: number } {
  const [todayYear, todayMonth] = requireDateOnlyParts(input.today);
  const [targetYear, targetMonth] = requireDateOnlyParts(input.targetDate);
  const startOffset = input.includeCurrentMonth ? 0 : 1;
  const months = Math.max(
    0,
    (targetYear - todayYear) * 12 + targetMonth - todayMonth - startOffset + 1,
  );
  const remaining = Math.max(
    input.targetAmountCents - input.initialAmountCents,
    0,
  );
  return {
    months,
    monthlyAmountCents: months > 0 ? Math.ceil(remaining / months) : remaining,
  };
}

function dateParts(year: number, month: number, day: number): string {
  return `${year.toString().padStart(4, "0")}-${month
    .toString()
    .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function requireDateOnlyParts(value: string): [number, number, number] {
  const parts = parseDateOnlyParts(value);
  if (!parts) throw new RangeError("Expected a valid YYYY-MM-DD date");
  return parts;
}
