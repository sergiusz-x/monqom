import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { AuditService } from "../src/shared/audit/audit.service";
import { WorkspaceRepository } from "../src/modules/workspace/workspace.repository";
import { WorkspaceService } from "../src/modules/workspace/workspace.service";
import { GoalsService } from "../src/modules/goals/goals.service";

const databaseUrl = process.env.INTEGRATION_TEST_DATABASE_URL;
if (
  !databaseUrl ||
  !/(^|[_-])test([_-]|$)/i.test(new URL(databaseUrl).pathname.slice(1))
) {
  throw new Error(
    "INTEGRATION_TEST_DATABASE_URL must point to a disposable test database",
  );
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
const auditService = new AuditService(prisma as never);
const workspaceService = new WorkspaceService(
  prisma as never,
  new WorkspaceRepository(prisma as never),
  auditService,
);
const goalsService = new GoalsService(
  prisma as never,
  workspaceService,
  auditService,
);

afterAll(async () => prisma.$disconnect());

describe("Goals savings overview and open goals (database)", () => {
  it("supports open goals, NULLS LAST ordering, CHECK constraints, balance snapshots, and atomic split deposits", async () => {
    const user = await prisma.user.create({
      data: {
        email: `goals-test-${Date.now()}@example.test`,
        name: "Goals Tester",
        passwordHash: "hash",
        emailVerified: true,
      },
    });
    const workspace = await prisma.workspace.create({
      data: {
        name: "Savings Test",
        timezone: "UTC",
        baseCurrency: "PLN",
      },
    });
    const otherWorkspace = await prisma.workspace.create({
      data: {
        name: "Foreign Savings Test",
        timezone: "UTC",
        baseCurrency: "EUR",
      },
    });

    try {
      // Enforce DB CHECK constraint against partial planStartMonth/target invariants
      await expect(
        prisma.$executeRaw`
          INSERT INTO "goals" ("id", "workspace_id", "name", "target_amount", "initial_amount", "currency", "target_date", "plan_start_month", "updated_at")
          VALUES ('bad-check-goal', ${workspace.id}, 'Invalid', NULL, 0, 'PLN', NULL, '2026-08-01'::date, NOW())
        `,
      ).rejects.toThrow();

      // Create an open fund, a target-only goal, and a dated goal
      const openFund = await goalsService.create(workspace.id, user.id, {
        name: "Emergency Fund",
        initial_amount: 500,
      });
      const targetOnly = await goalsService.create(workspace.id, user.id, {
        name: "New Laptop",
        target_amount: 4000,
        initial_amount: 1000,
      });
      const datedDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const datedGoal = await goalsService.create(workspace.id, user.id, {
        name: "Vacation",
        target_amount: 3000,
        initial_amount: 300,
        target_date: datedDate,
        include_current_month: false,
      });

      const ordered = await goalsService.list(workspace.id);
      expect(ordered.map((goal) => goal.id)).toEqual([
        datedGoal.id,
        openFund.id,
        targetOnly.id,
      ]);

      // Convert target-only goal to dated, then clear deadline back to null
      const promoted = await goalsService.update(
        workspace.id,
        user.id,
        targetOnly.id,
        {
          target_date: datedDate,
          include_current_month: true,
        },
      );
      expect(promoted.plan_start_month).not.toBeNull();

      const cleared = await goalsService.update(
        workspace.id,
        user.id,
        targetOnly.id,
        {
          target_date: null,
        },
      );
      expect(cleared.target_date).toBeNull();
      expect(cleared.plan_start_month).toBeNull();

      // Balance check lifecycle: unset -> unassigned -> split deposit -> matched -> stale after deposit
      const initialCheck = await goalsService.getBalanceCheck(workspace.id);
      expect(initialCheck).toMatchObject({
        state: "unset",
        pool_total: 1800,
      });

      const recorded = await goalsService.updateBalanceCheck(
        workspace.id,
        user.id,
        {
          amount: 2500,
        },
      );
      expect(recorded).toMatchObject({
        state: "unassigned",
        actual_balance: 2500,
        pool_total: 1800,
        difference: 700,
      });

      // Atomic rollback: split deposit referencing a foreign workspace goal leaves DB unchanged
      const foreignGoal = await goalsService.create(
        otherWorkspace.id,
        user.id,
        {
          name: "Foreign Goal",
        },
      );
      const todayStr = new Date().toISOString().slice(0, 10);
      await expect(
        goalsService.createSplitDeposit(workspace.id, user.id, {
          date: todayStr,
          items: [
            { goal_id: openFund.id, amount: 200 },
            { goal_id: foreignGoal.id, amount: 500 },
          ],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      const operationsAfterRollback = await prisma.goalOperation.count({
        where: { workspaceId: workspace.id },
      });
      expect(operationsAfterRollback).toBe(0);

      // Atomic split deposit committing exact unassigned 700 across open + target-only goal
      const splitResult = await goalsService.createSplitDeposit(
        workspace.id,
        user.id,
        {
          date: todayStr,
          note: "Monthly split",
          total_amount: 700,
          items: [
            { goal_id: openFund.id, amount: 400 },
            { goal_id: targetOnly.id, amount: 300 },
          ],
        },
      );
      expect(splitResult.total_amount).toBe(700);
      expect(splitResult.operations).toHaveLength(2);

      const matched = await goalsService.getBalanceCheck(workspace.id);
      expect(matched).toMatchObject({
        state: "matched",
        pool_total: 2500,
        difference: 0,
      });

      // Subsequent deposit moves state to stale instead of false over_allocated alarm
      await goalsService.createOperation(workspace.id, user.id, openFund.id, {
        type: "deposit",
        amount: 100,
        date: todayStr,
      });
      const staleAfterDeposit = await goalsService.getBalanceCheck(
        workspace.id,
      );
      expect(staleAfterDeposit).toMatchObject({
        state: "stale",
        pool_total: 2600,
        difference: null,
      });

      // Clearing balance check returns to unset
      await goalsService.clearBalanceCheck(workspace.id, user.id);
      expect((await goalsService.getBalanceCheck(workspace.id)).state).toBe(
        "unset",
      );

      // Unlocked workspace currency change clears any snapshot automatically
      const unlockedWs = await prisma.workspace.create({
        data: { name: "Unlocked Cur", timezone: "UTC", baseCurrency: "USD" },
      });
      try {
        await goalsService.updateBalanceCheck(unlockedWs.id, user.id, {
          amount: 1000,
        });
        await workspaceService.updateWorkspaceSettings(
          unlockedWs.id,
          { timezone: "UTC", baseCurrency: "EUR" },
          user.id,
        );
        const remainingSnapshots = await prisma.savingsBalanceSnapshot.count({
          where: { workspaceId: unlockedWs.id },
        });
        expect(remainingSnapshots).toBe(0);
      } finally {
        await prisma.workspace.delete({ where: { id: unlockedWs.id } });
      }
    } finally {
      await prisma.workspace.deleteMany({
        where: { id: { in: [workspace.id, otherWorkspace.id] } },
      });
      await prisma.user.delete({ where: { id: user.id } });
    }
  });

  it("rejects mismatched split total_amount", async () => {
    const user = await prisma.user.create({
      data: {
        email: `goals-mismatch-${Date.now()}@example.test`,
        name: "Mismatch Tester",
        passwordHash: "hash",
        emailVerified: true,
      },
    });
    const ws = await prisma.workspace.create({
      data: { name: "Mismatch Cur", timezone: "UTC", baseCurrency: "PLN" },
    });
    try {
      const g1 = await goalsService.create(ws.id, user.id, { name: "Buffer" });
      await expect(
        goalsService.createSplitDeposit(ws.id, user.id, {
          date: new Date().toISOString().slice(0, 10),
          total_amount: 500,
          items: [{ goal_id: g1.id, amount: 200 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    } finally {
      await prisma.workspace.delete({ where: { id: ws.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
  });
});
