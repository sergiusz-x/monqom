import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import GoalsPage from "@/pages/GoalsPage";
import { SalaryPrivacyProvider } from "@/contexts/SalaryPrivacyContext";
import api from "@/lib/api";
import { renderWithQueryClient } from "@/test/query-test-utils";
import type { Goal, SavingsBalanceCheck } from "@/types/goal";

const mocks = vi.hoisted(() => ({
  hide: false,
  goals: [] as Goal[],
  balanceCheck: null as SavingsBalanceCheck | null,
  updateBalanceCheck: vi.fn(),
  clearBalanceCheck: vi.fn(),
  splitDeposit: vi.fn(),
}));

vi.mock("@/hooks/useWorkspace", () => ({
  useWorkspace: () => ({
    workspaceId: "w",
    workspace: { id: "w", name: "Home", timezone: "UTC", baseCurrency: "PLN" },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useOptionalAuth: () => ({
    user: { id: "u1", updatedAt: "2026-08-01", hideSalaryAmounts: mocks.hide },
  }),
}));

vi.mock("@/hooks/useGoals", () => ({
  useGoals: () => ({
    goals: mocks.goals,
    isLoading: false,
    error: null,
    retry: vi.fn(),
  }),
  useSavingsBalanceCheck: () => ({
    balanceCheck: mocks.balanceCheck,
    isLoading: false,
    error: null,
    retry: vi.fn(),
  }),
}));

vi.mock("@/api/contract", () => ({
  goalsApi: {
    goalsControllerUpdateBalanceCheck: mocks.updateBalanceCheck,
    goalsControllerClearBalanceCheck: mocks.clearBalanceCheck,
    goalsControllerCreateSplitDeposit: mocks.splitDeposit,
  },
}));

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(),
  },
}));

const apiGet = api.get as ReturnType<typeof vi.fn>;

function renderGoalsPage() {
  return renderWithQueryClient(
    <SalaryPrivacyProvider>
      <MemoryRouter initialEntries={["/goals"]}>
        <Routes>
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/goals/:goalId" element={<p>Goal detail route</p>} />
        </Routes>
      </MemoryRouter>
    </SalaryPrivacyProvider>,
  );
}

describe("Goals overview, balance check, and split deposit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hide = false;
    mocks.goals = [
      {
        id: "g1",
        workspaceId: "w",
        name: "Emergency fund",
        targetAmount: null,
        initialAmount: 3000,
        currency: "PLN",
        targetDate: null,
        planStartMonth: null,
        archivedAt: null,
        currentAmount: 3000,
        remainingAmount: null,
        progressPercentage: null,
        remainingMonths: null,
        recommendedMonthlyAmount: null,
        status: "active",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "g2",
        workspaceId: "w",
        name: "Holiday",
        targetAmount: 5000,
        initialAmount: 2000,
        currency: "PLN",
        targetDate: "2027-07-01",
        planStartMonth: "2026-09",
        archivedAt: null,
        currentAmount: 2000,
        remainingAmount: 3000,
        progressPercentage: 40,
        remainingMonths: 11,
        recommendedMonthlyAmount: 272.73,
        status: "active",
        createdAt: "2026-01-02T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
      },
      {
        id: "g3",
        workspaceId: "w",
        name: "Gravel bike",
        targetAmount: 1000,
        initialAmount: 1000,
        currency: "PLN",
        targetDate: "2027-01-01",
        planStartMonth: "2026-06",
        archivedAt: null,
        currentAmount: 1000,
        remainingAmount: 0,
        progressPercentage: 100,
        remainingMonths: 5,
        recommendedMonthlyAmount: 0,
        status: "completed",
        createdAt: "2026-01-03T00:00:00Z",
        updatedAt: "2026-01-03T00:00:00Z",
      },
    ];
    mocks.balanceCheck = {
      currency: "PLN",
      poolTotal: 6000,
      completedCount: 1,
      completedTotal: 1000,
      excludedOtherCurrencyCount: 1,
      actualBalance: null,
      poolTotalAtCheck: null,
      checkedAt: null,
      difference: null,
      state: "unset",
    };
    apiGet.mockResolvedValue({
      data: {
        currency: "PLN",
        stale: false,
        allocations: [
          {
            goal_id: "g1",
            amount_cents: 50000,
            remaining_cents: 50000,
            archived: false,
          },
          {
            goal_id: "g2",
            amount_cents: 30000,
            remaining_cents: 12000,
            archived: false,
          },
          {
            goal_id: "g3",
            amount_cents: 20000,
            remaining_cents: 20000,
            archived: false,
          },
        ],
      },
    });
  });

  it("displays overview card with tab counts, completed cue, open fund card, and excluded currency footnote", async () => {
    const user = userEvent.setup();
    renderGoalsPage();

    expect(screen.getByText("Total saved")).toBeInTheDocument();
    expect(screen.getByText(/6[,. ]000[.,]00/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Active (2)" })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Completed (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Archived (0)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Open fund")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Savings breakdown" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Excludes 1 goal in another currency from PLN totals."),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Includes 1 completed goal" }),
    );
    expect(
      screen.getByRole("heading", { name: "Gravel bike" }),
    ).toBeInTheDocument();
  });

  it("saves actual balance check and supports stale clear flow without false over_allocated alarm", async () => {
    const user = userEvent.setup();
    mocks.updateBalanceCheck.mockResolvedValue({ data: {} });
    mocks.clearBalanceCheck.mockResolvedValue({});

    const { rerender } = renderGoalsPage();
    await user.click(
      screen.getByRole("button", { name: "Compare with actual savings" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Compare with actual savings",
    });
    const input = within(dialog).getByLabelText("Actual savings balance");
    await user.clear(input);
    await user.type(input, "750000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mocks.updateBalanceCheck).toHaveBeenCalledWith("w", {
        amount: 7500,
      }),
    );

    mocks.balanceCheck = {
      ...mocks.balanceCheck!,
      state: "stale",
      actualBalance: 6000,
      poolTotalAtCheck: 5800,
      checkedAt: "2026-08-19T10:00:00Z",
      difference: null,
    };
    rerender(
      <MemoryRouter initialEntries={["/goals"]}>
        <Routes>
          <Route path="/goals" element={<GoalsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByText(/Your goals changed after the last check/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Goals exceed actual balance/),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear comparison" }));
    await waitFor(() =>
      expect(mocks.clearBalanceCheck).toHaveBeenCalledWith("w"),
    );
  });

  it("assigns unassigned savings and prefills from monthly plan using remaining_cents", async () => {
    const user = userEvent.setup();
    mocks.splitDeposit.mockResolvedValue({ data: {} });
    mocks.balanceCheck = {
      ...mocks.balanceCheck!,
      state: "unassigned",
      actualBalance: 6620,
      poolTotalAtCheck: 6000,
      checkedAt: "2026-08-19T10:00:00Z",
      difference: 620,
    };

    renderGoalsPage();
    await user.click(screen.getByRole("button", { name: /Assign.*620/ }));

    const dialog = await screen.findByRole("dialog", { name: "Add savings" });
    expect(
      within(dialog).getByLabelText("Total transfer (optional helper)"),
    ).toHaveValue("620.00");

    await user.click(
      within(dialog).getByRole("button", { name: "Fill from monthly plan" }),
    );

    expect(within(dialog).getByLabelText("Emergency fund")).toHaveValue(
      "500.00",
    );
    expect(within(dialog).getByLabelText("Holiday")).toHaveValue("120.00");
    // Completed goal is hidden behind toggle by default
    expect(
      within(dialog).queryByLabelText("Gravel bike"),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mocks.splitDeposit).toHaveBeenCalledWith("w", {
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        total_amount: 620,
        items: [
          { goal_id: "g1", amount: 500 },
          { goal_id: "g2", amount: 120 },
        ],
      }),
    );
  });

  it("masks goal/overview amounts with tap-to-reveal without navigating away and gates monthly plan prefill when privacy is enabled", async () => {
    mocks.hide = true;
    mocks.balanceCheck = {
      ...mocks.balanceCheck!,
      state: "unassigned",
      actualBalance: 6500,
      poolTotalAtCheck: 6000,
      checkedAt: "2026-08-19T10:00:00Z",
      difference: 500,
    };
    const user = userEvent.setup();
    renderGoalsPage();

    // Assign button must not leak the hidden difference amount
    const assignButton = screen.getByRole("button", {
      name: "Assign unassigned",
    });
    expect(assignButton).toBeInTheDocument();

    // Tapping a blurred amount inside a GoalCard Link reveals it on the spot without navigating away
    const maskedButtons = screen.getAllByRole("button", {
      name: "Reveal savings amount",
    });
    expect(maskedButtons.length).toBeGreaterThan(2);
    await user.click(maskedButtons[maskedButtons.length - 1]!);
    expect(screen.queryByText("Goal detail route")).not.toBeInTheDocument();

    // Opening Add savings gates Fill from monthly plan behind explicit reveal first
    await user.click(assignButton);
    const dialog = await screen.findByRole("dialog", { name: "Add savings" });
    await user.click(
      within(dialog).getByRole("button", {
        name: "Reveal monthly plan to fill",
      }),
    );
    expect(within(dialog).getByLabelText("Emergency fund")).toHaveValue("");
    await user.click(
      within(dialog).getByRole("button", { name: "Fill from monthly plan" }),
    );
    expect(within(dialog).getByLabelText("Emergency fund")).toHaveValue(
      "500.00",
    );
  });
});
