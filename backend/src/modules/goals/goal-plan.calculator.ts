export type GoalStatus = "active" | "completed" | "overdue";

export interface GoalPlan {
  currentAmountCents: number;
  remainingAmountCents: number | null;
  progressPercentage: number | null;
  remainingMonths: number | null;
  recommendedMonthlyAmountCents: number | null;
  status: GoalStatus;
}

export function calculateGoalPlan(input: {
  targetAmountCents: number | null;
  initialAmountCents: number;
  depositedAmountCents: number;
  withdrawnAmountCents: number;
  targetDate: Date | null;
  planStartMonth: Date | null;
  today: Date;
}): GoalPlan {
  const currentAmountCents =
    input.initialAmountCents +
    input.depositedAmountCents -
    input.withdrawnAmountCents;

  if (input.targetAmountCents === null) {
    return {
      currentAmountCents,
      remainingAmountCents: null,
      progressPercentage: null,
      remainingMonths: null,
      recommendedMonthlyAmountCents: null,
      status: "active",
    };
  }

  const remainingAmountCents = Math.max(
    input.targetAmountCents - currentAmountCents,
    0,
  );
  const completed = currentAmountCents >= input.targetAmountCents;
  const progressPercentage =
    input.targetAmountCents === 0
      ? 0
      : Number(
          ((currentAmountCents / input.targetAmountCents) * 100).toFixed(2),
        );

  if (input.targetDate === null) {
    return {
      currentAmountCents,
      remainingAmountCents,
      progressPercentage,
      remainingMonths: null,
      recommendedMonthlyAmountCents: null,
      status: completed ? "completed" : "active",
    };
  }

  const overdue = compareDateOnly(input.targetDate, input.today) < 0;
  const status: GoalStatus = completed
    ? "completed"
    : overdue
      ? "overdue"
      : "active";
  const firstMonth = laterMonth(
    input.planStartMonth ?? startOfUtcMonth(input.today),
    startOfUtcMonth(input.today),
  );
  const targetMonth = startOfUtcMonth(input.targetDate);
  const remainingMonths = overdue
    ? 0
    : inclusiveMonthCount(firstMonth, targetMonth);

  return {
    currentAmountCents,
    remainingAmountCents,
    progressPercentage,
    remainingMonths,
    recommendedMonthlyAmountCents: completed
      ? 0
      : remainingMonths > 0
        ? Math.ceil(remainingAmountCents / remainingMonths)
        : null,
    status,
  };
}

export function dateInTimeZone(now: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get("year");
  const month = values.get("month");
  const day = values.get("day");

  if (!year || !month || !day) {
    throw new Error(
      "Intl.DateTimeFormat did not provide a complete calendar date",
    );
  }

  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
}

export function addUtcMonthsClamped(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)));
}

export function startOfUtcMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function inclusiveMonthCount(start: Date, end: Date): number {
  const count =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() -
    start.getUTCMonth() +
    1;
  return Math.max(count, 0);
}

function laterMonth(left: Date, right: Date): Date {
  return left.getTime() >= right.getTime()
    ? startOfUtcMonth(left)
    : startOfUtcMonth(right);
}

function compareDateOnly(left: Date, right: Date): number {
  return (
    Date.UTC(left.getUTCFullYear(), left.getUTCMonth(), left.getUTCDate()) -
    Date.UTC(right.getUTCFullYear(), right.getUTCMonth(), right.getUTCDate())
  );
}
