import { describe, expect, it } from "vitest";
import {
  addMonthsClamped,
  buildSavingsBreakdown,
  monthsUntilDate,
  previewMonthlyAmount,
  todayInTimeZone,
} from "@/lib/goals";
import type { Goal, SavingsBalanceCheck } from "@/types/goal";

function makeGoal(partial: Partial<Goal> & Pick<Goal, "id" | "name">): Goal {
  return {
    workspaceId: "w",
    targetAmount: null,
    initialAmount: 0,
    currency: "PLN",
    targetDate: null,
    planStartMonth: null,
    archivedAt: null,
    currentAmount: 0,
    remainingAmount: null,
    progressPercentage: null,
    remainingMonths: null,
    recommendedMonthlyAmount: null,
    status: "active",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...partial,
  };
}

function makeCheck(partial: Partial<SavingsBalanceCheck>): SavingsBalanceCheck {
  return {
    currency: "PLN",
    poolTotal: 0,
    completedCount: 0,
    completedTotal: 0,
    excludedOtherCurrencyCount: 0,
    actualBalance: null,
    poolTotalAtCheck: null,
    checkedAt: null,
    difference: null,
    state: "unset",
    ...partial,
  };
}

describe("goal planning helpers", () => {
  it("keeps the deadline slider and date clamped at month ends", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(monthsUntilDate("2026-01-31", "2026-02-28")).toBe(1);
    expect(monthsUntilDate("2026-01-31", "2026-03-01")).toBe(2);
  });

  it("defaults to next month and rounds the live monthly amount up", () => {
    expect(
      previewMonthlyAmount({
        targetAmountCents: 100_00,
        initialAmountCents: 20_00,
        today: "2026-08-19",
        targetDate: "2026-11-19",
        includeCurrentMonth: false,
      }),
    ).toEqual({ months: 3, monthlyAmountCents: 2667 });
  });

  it("optionally includes the current month", () => {
    expect(
      previewMonthlyAmount({
        targetAmountCents: 100_00,
        initialAmountCents: 0,
        today: "2026-08-19",
        targetDate: "2026-09-19",
        includeCurrentMonth: true,
      }),
    ).toEqual({ months: 2, monthlyAmountCents: 50_00 });
  });

  it("uses the workspace timezone for today's date", () => {
    expect(
      todayInTimeZone("Europe/Warsaw", new Date("2026-08-19T22:30:00Z")),
    ).toBe("2026-08-20");
  });

  it("caps breakdown at Top 5 goals plus Other goals and fresh unassigned savings, hiding single-segment bars", () => {
    const single = buildSavingsBreakdown(
      [makeGoal({ id: "g1", name: "Emergency", currentAmount: 1000 })],
      makeCheck({ state: "unset", poolTotal: 1000 }),
    );
    expect(single.showBar).toBe(false);
    expect(single.segments).toHaveLength(1);

    const sevenGoals = [1, 2, 3, 4, 5, 6, 7].map((i) =>
      makeGoal({ id: `g${i}`, name: `Goal ${i}`, currentAmount: i * 100 }),
    );
    sevenGoals.push(
      makeGoal({
        id: "arch",
        name: "Archived",
        currentAmount: 9999,
        archivedAt: "2026-05-01T00:00:00Z",
      }),
      makeGoal({
        id: "eur",
        name: "Euro",
        currency: "EUR",
        currentAmount: 5000,
      }),
    );

    const breakdown = buildSavingsBreakdown(
      sevenGoals,
      makeCheck({
        state: "unassigned",
        poolTotal: 2800,
        difference: 200,
      }),
    );

    expect(breakdown.showBar).toBe(true);
    expect(breakdown.totalAmount).toBe(3000);
    expect(breakdown.segments.map((s) => s.key)).toEqual([
      "goal-g7",
      "goal-g6",
      "goal-g5",
      "goal-g4",
      "goal-g3",
      "other-goals",
      "unassigned",
    ]);
    expect(
      breakdown.segments.find((s) => s.key === "other-goals"),
    ).toMatchObject({
      otherCount: 2,
      amount: 300,
      color: "var(--chart-6)",
    });
    expect(
      breakdown.segments.find((s) => s.key === "unassigned"),
    ).toMatchObject({
      amount: 200,
      color: "var(--chart-7)",
    });
  });
});
