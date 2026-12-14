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

  it("distinguishes assigned savings from the breakdown total", () => {
    mocks.balanceCheck = {
      ...mocks.balanceCheck!,
      state: "unassigned",
      actualBalance: 7000,
      difference: 1000,
    };
    renderGoalsPage();

    expect(screen.getByText("Assigned to goals")).toBeInTheDocument();
    const total = screen.getByText("Total in breakdown").parentElement;
    expect(total).toHaveTextContent(/7[,. ]000[.,]00/);
    expect(
      screen.getAllByText("Emergency fund")[0]!.closest("button"),
    ).toBeNull();
  });

  it("saves actual balance check and supports stale clear flow without false over_allocated alarm", async () => {
    const user = userEvent.setup();
    mocks.updateBalanceCheck.mockResolvedValue({ data: {} });
    mocks.clearBalanceCheck.mockResolvedValue({});

    const { rerender } = renderGoalsPage();
    await user.click(
      screen.getByRole("button", { name: "Check savings balance" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Check savings balance",
    });
    const input = within(dialog).getByLabelText("Actual savings balance");
    expect(input).toHaveValue("");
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

  it("provides distinct labels and an optional transfer total for manual deposits", async () => {
    const user = userEvent.setup();
    renderGoalsPage();
    await user.click(screen.getByRole("button", { name: "Split a deposit" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a deposit" });
    await user.click(
      await within(dialog).findByRole("button", { name: "Enter manually" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "+ Add another goal" }),
    );
    await user.selectOptions(
      within(dialog).getAllByLabelText("Goal")[1]!,
      "g2",
    );
    expect(
      within(dialog).getByLabelText("Deposit amount for Emergency fund"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText("Deposit amount for Holiday"),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByText("Deposit details"));
    expect(
      within(dialog).getByLabelText("Bank or transfer total (optional)"),
    ).toHaveValue("");
  });

  it("prefills planned amounts and validates an editable transfer total", async () => {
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
    const dialog = await screen.findByRole("dialog", { name: "Add a deposit" });
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Fill active goals from this month's plan",
      }),
    );
    expect(
      within(dialog).getByLabelText("Deposit amount for Emergency fund"),
    ).toHaveValue("500.00");
    expect(
      within(dialog).getByLabelText("Deposit amount for Holiday"),
    ).toHaveValue("120.00");
    await user.click(within(dialog).getByText("Deposit details"));
    const total = within(dialog).getByLabelText(
      "Bank or transfer total (optional)",
    );
    expect(total).toHaveValue("620.00");
    await user.clear(total);
    await user.type(total, "50000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(mocks.splitDeposit).not.toHaveBeenCalled();
    await user.clear(total);
    await user.type(total, "62000");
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

  it("allows assigning only part of the unassigned balance", async () => {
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
    const dialog = await screen.findByRole("dialog", { name: "Add a deposit" });
    await user.click(
      await within(dialog).findByRole("button", { name: "Enter manually" }),
    );
    await user.type(
      within(dialog).getByLabelText("Deposit amount for Emergency fund"),
      "10000",
    );
    await user.click(within(dialog).getByText("Deposit details"));
    await user.clear(
      within(dialog).getByLabelText("Bank or transfer total (optional)"),
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(mocks.splitDeposit).toHaveBeenCalledWith("w", {
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        items: [{ goal_id: "g1", amount: 100 }],
      }),
    );
  });

  it("requires revealing the monthly plan before prefilling private amounts", async () => {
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
    const assignButton = screen.getByRole("button", {
      name: "Assign unassigned",
    });
    const masked = screen.getAllByRole("button", {
      name: "Reveal savings amount",
    });
    expect(masked.length).toBeGreaterThan(2);
    await user.click(masked[masked.length - 1]!);
    expect(screen.queryByText("Goal detail route")).not.toBeInTheDocument();
    await user.click(assignButton);
    const dialog = await screen.findByRole("dialog", { name: "Add a deposit" });
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Reveal monthly plan amounts",
      }),
    );
    expect(
      within(dialog).queryByLabelText("Deposit amount for Emergency fund"),
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", {
        name: "Fill active goals from this month's plan",
      }),
    );
    expect(
      within(dialog).getByLabelText("Deposit amount for Emergency fund"),
    ).toHaveValue("500.00");
  });
});
