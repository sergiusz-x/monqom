/**
 * Wire-format contracts returned by the backend. These types intentionally
 * mirror the public JSON API and must not leak into components.
 */
export interface ApiTransaction {
  id: string;
  workspace_id: string;
  category_id: string | null;
  integration_id?: string | null;
  integration_name?: string | null;
  payment_source_id: string | null;
  type: "expense" | "income";
  amount: number;
  currency: string;
  date: string;
  description: string;
  notes: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ApiTransactionsPage {
  data: ApiTransaction[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApiBudget {
  id: string;
  category_id: string;
  amount: number;
  currency: string;
  year: number;
  month: number;
}

export interface ApiBudgetProgressItem {
  category_id: string;
  category_name: string;
  category_system_key?: string | null;
  budget_amount: number | null;
  limit: number | null;
  spent: number;
  remaining: number | null;
  percentage: number | null;
}

export interface ApiGoalOperation {
  id: string;
  goal_id: string;
  type: "deposit" | "withdrawal";
  amount: number;
  date: string;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiGoal {
  id: string;
  workspace_id: string;
  name: string;
  target_amount: number | null;
  initial_amount: number;
  currency: string;
  target_date: string | null;
  plan_start_month: string | null;
  archived_at: string | null;
  current_amount: number;
  remaining_amount: number | null;
  progress_percentage: number | null;
  remaining_months: number | null;
  recommended_monthly_amount: number | null;
  status: "active" | "completed" | "overdue";
  operations?: ApiGoalOperation[];
  created_at: string;
  updated_at: string;
}

export type ApiSavingsBalanceCheckState =
  "unset" | "unassigned" | "matched" | "over_allocated" | "stale";

export interface ApiSavingsBalanceCheck {
  currency: string;
  pool_total: number;
  completed_count: number;
  completed_total: number;
  excluded_other_currency_count: number;
  actual_balance: number | null;
  pool_total_at_check: number | null;
  checked_at: string | null;
  difference: number | null;
  state: ApiSavingsBalanceCheckState;
}

export interface ApiGoalSplitDepositResponse {
  date: string;
  note: string | null;
  total_amount: number;
  operations: ApiGoalOperation[];
}

export type ApiPaymentSourceType =
  "cash" | "debit_card" | "credit_card" | "bank" | "other";

export interface ApiPaymentSource {
  id: string;
  workspace_id: string;
  name: string;
  type: ApiPaymentSourceType;
  system_key: string | null;
  is_archived?: boolean;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiCategory {
  id: string;
  name: string;
  system_key?: string | null;
  type?: "expense" | "income";
  icon: string | null;
  parent_id: string | null;
  sort_order: number;
  is_archived?: boolean;
  archived_at?: string | null;
  children: ApiCategory[];
}

export interface ApiSpendingSummary {
  month: string;
  currency: string;
  current_total: number;
  previous_total: number;
  change_amount: number;
  change_percentage: number | null;
  direction: "up" | "down" | "flat";
  income_total?: number;
  net_total?: number;
}

export interface ApiCategoryBreakdownItem {
  category_id: string | null;
  category_name: string;
  category_system_key?: string | null;
  category_color: string | null;
  amount: number;
  percentage: number;
}

export interface ApiCategoryBreakdown {
  month: string;
  currency: string;
  total_spending: number;
  categories: ApiCategoryBreakdownItem[];
}

export interface ApiSpendingTrendItem {
  month: string;
  total: number;
}

export interface ApiDashboardOverview {
  summary: ApiSpendingSummary;
  spending_pace?: {
    change_percentage: number;
    direction: "up" | "down" | "flat";
  } | null;
  category_breakdown: ApiCategoryBreakdown;
  spending_trend: ApiSpendingTrendItem[];
  financial_trend?: Array<{
    month: string;
    income: number | null;
    spending: number | null;
  }>;
  recent_transactions: ApiTransaction[];
}
