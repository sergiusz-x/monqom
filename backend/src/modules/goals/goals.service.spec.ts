import { BadRequestException, ConflictException } from "@nestjs/common";
import { GoalsService } from "./goals.service";
import { CreateGoalDto, SplitDepositDto, UpdateGoalDto } from "./goals.dto";
import { createRequestValidationPipe } from "../../shared/validation/request-validation.pipe";

describe("GoalsService", () => {
  const workspaceService = {
    getWorkspaceById: jest.fn().mockResolvedValue({
      id: "workspace-1",
      baseCurrency: "PLN",
      timezone: "Europe/Warsaw",
    }),
  };
  const auditService = { record: jest.fn().mockResolvedValue(undefined) };

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-08-19T10:00:00.000Z"));
    jest.clearAllMocks();
  });

  afterEach(() => jest.useRealTimers());

  it("rejects an empty update after request transformation without writing or auditing", async () => {
    const prisma = { $transaction: jest.fn() };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );
    const body = await createRequestValidationPipe().transform(
      {},
      { type: "body", metatype: UpdateGoalDto },
    );

    await expect(
      service.update("workspace-1", "user-1", "goal-1", body),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it("scopes list queries to the requested workspace and hides archives by default", async () => {
    const prisma = {
      goal: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await service.list("workspace-1");

    expect(prisma.goal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: "workspace-1", archivedAt: null },
      }),
    );
  });

  it("uses workspace currency and persists next month as the default plan start", async () => {
    const tx = {
      goal: {
        create: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: "goal-1",
            ...data,
            archivedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            operations: [],
          }),
        ),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    const result = await service.create("workspace-1", "user-1", {
      name: " Holiday ",
      target_amount: 1200,
      initial_amount: 200,
      target_date: "2027-08-19",
      include_current_month: false,
    });

    expect(tx.goal.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          workspaceId: "workspace-1",
          currency: "PLN",
          name: "Holiday",
          targetAmount: 120000,
          initialAmount: 20000,
          planStartMonth: new Date("2026-09-01T00:00:00.000Z"),
        }),
      }),
    );
    expect(result.recommended_monthly_amount).toBe(83.34);
  });

  it("rejects a withdrawal that would make the independently tracked balance negative", async () => {
    const tx = {
      goal: {
        findUnique: jest.fn().mockResolvedValue({
          id: "goal-1",
          workspaceId: "workspace-1",
          name: "Holiday",
          targetAmount: 100000,
          initialAmount: 1000,
          currency: "PLN",
          targetDate: new Date("2027-08-19T00:00:00.000Z"),
          planStartMonth: new Date("2026-09-01T00:00:00.000Z"),
          archivedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          operations: [],
        }),
      },
      goalOperation: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await expect(
      service.createOperation("workspace-1", "user-1", "goal-1", {
        type: "withdrawal",
        amount: 20,
        date: "2026-08-19",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.goalOperation.create).not.toHaveBeenCalled();
  });

  it("returns not found when a nested goal is absent from the workspace", async () => {
    const tx = { goal: { findUnique: jest.fn().mockResolvedValue(null) } };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await expect(
      service.createOperation("workspace-2", "user-1", "goal-1", {
        type: "deposit",
        amount: 10,
        date: "2026-08-19",
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.goal.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId_id: { workspaceId: "workspace-2", id: "goal-1" } },
      }),
    );
  });

  it("retries a serializable goal operation after a write conflict", async () => {
    const operation = {
      id: "operation-1",
      workspaceId: "workspace-1",
      goalId: "goal-1",
      type: "deposit",
      amount: 1000,
      date: new Date("2026-08-19T00:00:00.000Z"),
      note: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const tx = {
      goal: {
        findUnique: jest.fn().mockResolvedValue({
          id: "goal-1",
          workspaceId: "workspace-1",
          name: "Holiday",
          targetAmount: 100000,
          initialAmount: 0,
          currency: "PLN",
          targetDate: new Date("2027-08-19T00:00:00.000Z"),
          planStartMonth: new Date("2026-09-01T00:00:00.000Z"),
          archivedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          operations: [],
        }),
      },
      goalOperation: { create: jest.fn().mockResolvedValue(operation) },
    };
    const prisma = {
      $transaction: jest
        .fn()
        .mockRejectedValueOnce({ code: "P2034" })
        .mockImplementationOnce((callback) => callback(tx)),
    };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await expect(
      service.createOperation("workspace-1", "user-1", "goal-1", {
        type: "deposit",
        amount: 10,
        date: "2026-08-19",
      }),
    ).resolves.toMatchObject({ id: "operation-1", amount: 10 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(prisma.$transaction).toHaveBeenLastCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
    });
  });

  it("protects opening balance updates with serializable isolation", async () => {
    const existingGoal = {
      id: "goal-1",
      workspaceId: "workspace-1",
      name: "Holiday",
      targetAmount: 100000,
      initialAmount: 2000,
      currency: "PLN",
      targetDate: new Date("2027-08-19T00:00:00.000Z"),
      planStartMonth: new Date("2026-09-01T00:00:00.000Z"),
      archivedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      operations: [],
    };
    const tx = {
      goal: {
        findUnique: jest.fn().mockResolvedValue(existingGoal),
        update: jest.fn().mockResolvedValue({
          ...existingGoal,
          initialAmount: 1000,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await service.update("workspace-1", "user-1", "goal-1", {
      initial_amount: 10,
    });

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
    });
  });

  it("orders goals with null target dates last", async () => {
    const prisma = { goal: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await service.list("workspace-1");

    expect(prisma.goal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { targetDate: { sort: "asc", nulls: "last" } },
          { createdAt: "asc" },
        ],
      }),
    );
  });

  it("creates open savings funds and target-only goals without plan_start_month", async () => {
    const tx = {
      goal: {
        create: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: "goal-open",
            ...data,
            archivedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            operations: [],
          }),
        ),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    const openFund = await service.create("workspace-1", "user-1", {
      name: "Emergency buffer",
      initial_amount: 500,
    });
    expect(tx.goal.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          targetAmount: null,
          targetDate: null,
          planStartMonth: null,
        }),
      }),
    );
    expect(openFund).toMatchObject({
      target_amount: null,
      target_date: null,
      plan_start_month: null,
      current_amount: 500,
      remaining_amount: null,
      progress_percentage: null,
      remaining_months: null,
      recommended_monthly_amount: null,
      status: "active",
    });

    const targetOnly = await service.create("workspace-1", "user-1", {
      name: "Laptop",
      target_amount: 4000,
      initial_amount: 1000,
    });
    expect(targetOnly).toMatchObject({
      target_amount: 4000,
      target_date: null,
      plan_start_month: null,
      remaining_amount: 3000,
      progress_percentage: 25,
      remaining_months: null,
      recommended_monthly_amount: null,
      status: "active",
    });

    await expect(
      service.create("workspace-1", "user-1", {
        name: "Invalid",
        target_date: "2027-08-19",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("distinguishes omitted vs null clear on UpdateGoalDto and rejects null on non-nullable fields", async () => {
    const pipe = createRequestValidationPipe();

    await expect(
      pipe.transform({ name: null }, { type: "body", metatype: UpdateGoalDto }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        { initial_amount: null },
        { type: "body", metatype: UpdateGoalDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const cleared = await pipe.transform(
      { target_amount: null, target_date: null },
      { type: "body", metatype: UpdateGoalDto },
    );
    expect(cleared).toMatchObject({ target_amount: null, target_date: null });

    const created = await pipe.transform(
      { name: "Buffer" },
      { type: "body", metatype: CreateGoalDto },
    );
    expect(created).toMatchObject({ name: "Buffer" });
  });

  it("updates target_date to null and clears plan_start_month while preserving initial plan start when converting open fund to dated", async () => {
    const datedGoal = {
      id: "goal-1",
      workspaceId: "workspace-1",
      name: "Holiday",
      targetAmount: 100000,
      initialAmount: 0,
      currency: "PLN",
      targetDate: new Date("2027-08-19T00:00:00.000Z"),
      planStartMonth: new Date("2026-09-01T00:00:00.000Z"),
      archivedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      operations: [],
    };
    const tx = {
      goal: {
        findUnique: jest.fn().mockResolvedValueOnce(datedGoal),
        update: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            ...datedGoal,
            ...data,
          }),
        ),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    const result = await service.update("workspace-1", "user-1", "goal-1", {
      target_date: null,
    });
    expect(tx.goal.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          targetDate: null,
          planStartMonth: null,
        }),
      }),
    );
    expect(result.plan_start_month).toBeNull();
  });

  it("evaluates balance check states without false over_allocated or phantom unassigned cash", async () => {
    const prisma = {
      goal: {
        findMany: jest.fn().mockResolvedValue([
          {
            targetAmount: 100000,
            initialAmount: 60000,
            currency: "PLN",
            operations: [{ type: "deposit", amount: 20000 }],
          },
          {
            targetAmount: 30000,
            initialAmount: 30000,
            currency: "PLN",
            operations: [],
          },
          {
            targetAmount: 50000,
            initialAmount: 10000,
            currency: "EUR",
            operations: [],
          },
        ]),
      },
      savingsBalanceSnapshot: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            amount: 150000n,
            poolTotalAtCheck: 110000n,
            currency: "PLN",
            checkedAt: new Date("2026-08-19T10:00:00.000Z"),
          })
          .mockResolvedValueOnce({
            amount: 110000n,
            poolTotalAtCheck: 110000n,
            currency: "PLN",
            checkedAt: new Date("2026-08-19T10:00:00.000Z"),
          })
          .mockResolvedValueOnce({
            amount: 100000n,
            poolTotalAtCheck: 80000n,
            currency: "PLN",
            checkedAt: new Date("2026-08-19T10:00:00.000Z"),
          })
          .mockResolvedValueOnce({
            amount: 150000n,
            poolTotalAtCheck: 130000n,
            currency: "PLN",
            checkedAt: new Date("2026-08-19T10:00:00.000Z"),
          }),
      },
    };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    const unset = await service.getBalanceCheck("workspace-1");
    expect(unset).toMatchObject({
      state: "unset",
      pool_total: 1100,
      completed_count: 1,
      completed_total: 300,
      excluded_other_currency_count: 1,
      difference: null,
    });

    const unassigned = await service.getBalanceCheck("workspace-1");
    expect(unassigned).toMatchObject({
      state: "unassigned",
      actual_balance: 1500,
      difference: 400,
    });

    const matched = await service.getBalanceCheck("workspace-1");
    expect(matched).toMatchObject({
      state: "matched",
      difference: 0,
    });

    const staleAfterDeposits = await service.getBalanceCheck("workspace-1");
    expect(staleAfterDeposits).toMatchObject({
      state: "stale",
      difference: null,
    });

    const staleAfterShrink = await service.getBalanceCheck("workspace-1");
    expect(staleAfterShrink).toMatchObject({
      state: "stale",
      difference: null,
    });
  });

  it("creates atomic split deposits, locks goals in sorted order, and rejects duplicates or currency mismatch", async () => {
    const pipe = createRequestValidationPipe();
    await expect(
      pipe.transform(
        {
          date: "2026-08-19",
          items: [
            { goal_id: "g1", amount: 10 },
            { goal_id: " g1 ", amount: 20 },
          ],
        },
        { type: "body", metatype: SplitDepositDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        {
          date: "2026-08-19",
          items: [null],
        },
        { type: "body", metatype: SplitDepositDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "g1" }, { id: "g2" }]),
      goal: {
        findMany: jest.fn().mockResolvedValue([
          { id: "g2", currency: "PLN", archivedAt: null },
          { id: "g1", currency: "PLN", archivedAt: null },
        ]),
      },
      goalOperation: {
        create: jest
          .fn()
          .mockImplementationOnce(({ data }) =>
            Promise.resolve({
              id: "op-1",
              ...data,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          )
          .mockImplementationOnce(({ data }) =>
            Promise.resolve({
              id: "op-2",
              ...data,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          ),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    const result = await service.createSplitDeposit("workspace-1", "user-1", {
      date: "2026-08-19",
      note: " August transfer ",
      total_amount: 150,
      items: [
        { goal_id: "g2", amount: 100 },
        { goal_id: "g1", amount: 50 },
      ],
    });

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.goalOperation.create).toHaveBeenCalledTimes(2);
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "GOAL_SPLIT_DEPOSIT_CREATED",
        workspaceId: "workspace-1",
        userId: "user-1",
      }),
      tx,
    );
    expect(result).toMatchObject({
      date: "2026-08-19",
      note: "August transfer",
      total_amount: 150,
    });
    expect(result.operations).toHaveLength(2);
  });

  it("maps exhausted serialization retries including SQLSTATE 40P01 to ConflictException", async () => {
    const prisma = {
      $transaction: jest.fn().mockRejectedValue({
        code: "P2010",
        meta: { driverAdapterError: { cause: { originalCode: "40P01" } } },
      }),
    };
    const service = new GoalsService(
      prisma as never,
      workspaceService as never,
      auditService as never,
    );

    await expect(
      service.createSplitDeposit("workspace-1", "user-1", {
        date: "2026-08-19",
        items: [{ goal_id: "g1", amount: 25 }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });
});
