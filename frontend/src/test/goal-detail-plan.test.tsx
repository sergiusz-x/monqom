import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GoalDetailPage from "@/pages/GoalDetailPage";
import { renderWithQueryClient } from "@/test/query-test-utils";

const mocks = vi.hoisted(() => ({
  hide: false,
  goal: null as null | Record<string, unknown>,
  archive: vi.fn(),
}));
vi.mock("@/hooks/useWorkspace", () => ({
  useWorkspace: () => ({
    workspaceId: "w",
    workspace: { id: "w", timezone: "UTC", baseCurrency: "PLN" },
    isLoading: false,
  }),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useOptionalAuth: () => ({ user: { hideSalaryAmounts: mocks.hide } }),
}));
vi.mock("@/hooks/useGoals", () => ({
  useGoal: () => ({
    goal: mocks.goal,
    isLoading: false,
    error: null,
  }),
}));
vi.mock("@/api/contract", () => ({
  goalsApi: {
    goalsControllerArchive: mocks.archive,
  },
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn().mockResolvedValue({
      data: {
        currency: "PLN",
        allocations: [{ goal_id: "g", amount_cents: 25000 }],
      },
    }),
  },
}));
function renderPage() {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={["/goals/g"]}>
      <Routes>
        <Route path="/goals/:goalId" element={<GoalDetailPage />} />
        <Route path="/budgets" element={<p>Monthly budget</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
describe("goal detail", () => {
  beforeEach(() => {
    mocks.hide = false;
    mocks.archive.mockReset();
    mocks.goal = {
      id: "g",
      name: "Holiday",
      initialAmount: 0,
      currentAmount: 100,
      targetAmount: 1000,
      targetDate: "2030-01-01",
      planStartMonth: "2026-01",
      archivedAt: null,
      currency: "PLN",
      remainingAmount: 900,
      progressPercentage: 10,
      status: "active",
      remainingMonths: 12,
      recommendedMonthlyAmount: 75,
      operations: [],
    };
  });
  it("shows the planned amount and opens a withdrawal directly", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText(/Planned:.*250[.,]00/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Withdraw money" }));
    expect(
      screen.getByRole("heading", { name: "Withdraw money" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Withdrawal" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("does not expose the planned amount and masks goal amounts when privacy is enabled", async () => {
    mocks.hide = true;
    renderPage();
    expect(
      await screen.findByText("See the planned amount in your monthly plan."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Planned:.*250[.,]00/)).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Reveal savings amount" }).length,
    ).toBeGreaterThan(0);
  });

  it("renders open savings funds cleanly without target or deadline", () => {
    mocks.goal = {
      id: "g",
      name: "Emergency buffer",
      initialAmount: 500,
      currentAmount: 750,
      targetAmount: null,
      targetDate: null,
      planStartMonth: null,
      archivedAt: null,
      currency: "PLN",
      remainingAmount: null,
      progressPercentage: null,
      status: "active",
      remainingMonths: null,
      recommendedMonthlyAmount: null,
      operations: [],
    };
    renderPage();
    expect(
      screen.getByRole("heading", { name: "Emergency buffer" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByText(/750[.,]00/)).toBeInTheDocument();
    expect(screen.getByText("No target limit")).toBeInTheDocument();
  });

  it("shows completed lifecycle notice and lets user archive directly without suggesting withdrawal", async () => {
    const user = userEvent.setup();
    mocks.archive.mockResolvedValue({ data: { id: "g" } });
    mocks.goal = {
      ...mocks.goal,
      currentAmount: 1000,
      remainingAmount: 0,
      progressPercentage: 100,
      status: "completed",
      recommendedMonthlyAmount: 0,
    };
    renderPage();
    expect(
      screen.getByText(
        /This goal is complete, and its saved balance stays in your total savings until you archive it/,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Archive goal" }));
    await user.click(screen.getByRole("button", { name: "Archive" }));
    expect(mocks.archive).toHaveBeenCalledWith("g", "w");
  });
});
