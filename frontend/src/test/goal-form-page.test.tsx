import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import GoalFormPage from "@/pages/GoalFormPage";
import { renderWithQueryClient as render } from "@/test/query-test-utils";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("@/hooks/useWorkspace", () => ({
  useWorkspace: () => ({
    workspaceId: "workspace-1",
    workspace: {
      id: "workspace-1",
      name: "Home",
      timezone: "Europe/Warsaw",
      baseCurrency: "PLN",
      lastPaymentSourceId: null,
      baseCurrencyLocked: false,
    },
    workspaces: [],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    patchWorkspace: vi.fn(),
    setActiveWorkspace: vi.fn(),
  }),
}));

vi.mock("@/api/contract", () => ({
  goalsApi: {
    goalsControllerCreate: mocks.create,
  },
}));

describe("GoalFormPage", () => {
  beforeEach(() => {
    mocks.create.mockReset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-08-31T22:30:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("defaults target date to blank and bounds date picker from workspace-local day", async () => {
    render(
      <MemoryRouter initialEntries={["/goals/new"]}>
        <GoalFormPage />
      </MemoryRouter>,
    );

    const dateInput = await screen.findByLabelText("Target date");
    expect(dateInput).toHaveValue("");
    // In Europe/Warsaw at 2026-08-31T22:30Z, today is 2026-09-01, so min is 2026-10-01
    expect(dateInput).toHaveAttribute("min", "2026-10-01");
    expect(
      screen.queryByRole("checkbox", { name: /Start saving this month/ }),
    ).not.toBeInTheDocument();
  });

  it("creates an open savings fund with only a name", async () => {
    const user = userEvent.setup();
    mocks.create.mockResolvedValue({
      data: {
        id: "open-1",
        workspace_id: "workspace-1",
        name: "Emergency Fund",
        target_amount: null,
        initial_amount: 0,
        currency: "PLN",
        target_date: null,
        plan_start_month: null,
        archived_at: null,
        current_amount: 0,
        remaining_amount: null,
        progress_percentage: null,
        remaining_months: null,
        recommended_monthly_amount: null,
        status: "active",
        operations: [],
        created_at: "2026-09-01T00:00:00.000Z",
        updated_at: "2026-09-01T00:00:00.000Z",
      },
    });

    render(
      <MemoryRouter initialEntries={["/goals/new"]}>
        <GoalFormPage />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Goal name/), "Emergency Fund");
    await user.click(screen.getByRole("button", { name: "Create goal" }));

    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith("workspace-1", {
        name: "Emergency Fund",
        initial_amount: 0,
      }),
    );
  });

  it("reveals start-saving checkbox only when both target amount and target date are set", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/goals/new"]}>
        <GoalFormPage />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText("Target amount"), "120000");
    expect(
      screen.queryByRole("checkbox", { name: /Start saving this month/ }),
    ).not.toBeInTheDocument();

    const dateInput = screen.getByLabelText("Target date");
    await user.type(dateInput, "2027-09-01");

    expect(
      await screen.findByRole("checkbox", { name: /Start saving this month/ }),
    ).toBeInTheDocument();
  });
});
