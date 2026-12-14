export type GoalStatus = "active" | "completed" | "overdue";
export type GoalOperationType = "deposit" | "withdrawal";
export type SavingsBalanceCheckState =
  "unset" | "unassigned" | "matched" | "over_allocated" | "stale";

export interface GoalOperation {
  id: string;
  goalId: string;
  type: GoalOperationType;
  amount: number;
  date: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Goal {
  id: string;
  workspaceId: string;
  name: string;
  targetAmount: number | null;
  initialAmount: number;
  currency: string;
  targetDate: string | null;
  planStartMonth: string | null;
  archivedAt: string | null;
  currentAmount: number;
  remainingAmount: number | null;
  progressPercentage: number | null;
  remainingMonths: number | null;
  recommendedMonthlyAmount: number | null;
  status: GoalStatus;
  operations?: GoalOperation[];
  createdAt: string;
  updatedAt: string;
}

export interface SavingsBalanceCheck {
  currency: string;
  poolTotal: number;
  completedCount: number;
  completedTotal: number;
  excludedOtherCurrencyCount: number;
  actualBalance: number | null;
  poolTotalAtCheck: number | null;
  checkedAt: string | null;
  difference: number | null;
  state: SavingsBalanceCheckState;
}

export interface SavingsBreakdownSegment {
  key: string;
  kind: "goal" | "other" | "unassigned";
  goalId?: string;
  name?: string;
  otherCount?: number;
  amount: number;
  percentage: number;
  color: string;
}

export interface SavingsBreakdown {
  currency: string;
  totalAmount: number;
  segments: SavingsBreakdownSegment[];
  showBar: boolean;
}
