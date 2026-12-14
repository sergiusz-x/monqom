import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Goal, GoalOperation, Prisma } from "@prisma/client";
import { AuditService } from "../../shared/audit/audit.service";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from "../../shared/audit/audit.types";
import { PrismaService } from "../../shared/database/prisma.service";
import { parseDateOnly } from "../../shared/utils/validation";
import { centsToDisplayAmount } from "../../shared/currency/display-values";
import { WorkspaceService } from "../workspace/workspace.service";
import {
  CreateGoalDto,
  GoalOperationDto,
  SplitDepositDto,
  UpdateGoalDto,
  UpdateSavingsBalanceDto,
} from "./goals.dto";
import {
  addUtcMonthsClamped,
  calculateGoalPlan,
  dateInTimeZone,
  startOfUtcMonth,
} from "./goal-plan.calculator";

const GOAL_NOT_FOUND = "Goal not found";
const GOAL_ARCHIVED = "Archived goals are read-only";
const NEGATIVE_BALANCE = "Goal balance cannot be negative";
const DATE_RANGE = "Target date must be between 1 and 120 months from today";
const TARGET_DATE_REQUIRES_AMOUNT = "Target date requires a target amount";
const DUPLICATE_GOAL_ID = "Duplicate goal_id values are not allowed";
const SPLIT_TOTAL_MISMATCH =
  "Total amount must equal the sum of split deposit items";
const GOAL_CURRENCY_MISMATCH =
  "Goal currency must match workspace base currency";
const SERIALIZATION_CONFLICT_MESSAGE =
  "Resource was modified concurrently; please try again";
const SERIALIZABLE_RETRY_LIMIT = 3;

export type SavingsBalanceCheckState =
  "unset" | "unassigned" | "matched" | "over_allocated" | "stale";

export interface SavingsBalanceCheckResult {
  currency: string;
  pool_total: number;
  completed_count: number;
  completed_total: number;
  excluded_other_currency_count: number;
  actual_balance: number | null;
  pool_total_at_check: number | null;
  checked_at: string | null;
  difference: number | null;
  state: SavingsBalanceCheckState;
}

type GoalWithOperations = Prisma.GoalGetPayload<{
  include: { operations: true };
}>;

@Injectable()
export class GoalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceService: WorkspaceService,
    private readonly auditService: AuditService,
  ) {}

  async list(workspaceId: string, includeArchived = false) {
    const context = await this.context(workspaceId);
    const goals = await this.prisma.goal.findMany({
      where: { workspaceId, ...(includeArchived ? {} : { archivedAt: null }) },
      include: { operations: true },
      orderBy: [
        { targetDate: { sort: "asc", nulls: "last" } },
        { createdAt: "asc" },
      ],
    });
    return goals.map((goal) => mapGoal(goal, context.today, false));
  }

  async get(workspaceId: string, goalId: string) {
    const context = await this.context(workspaceId);
    const goal = await this.findGoal(workspaceId, goalId, this.prisma);
    return mapGoal(goal, context.today, true);
  }

  async getBalanceCheck(
    workspaceId: string,
  ): Promise<SavingsBalanceCheckResult> {
    const context = await this.context(workspaceId);
    return this.computeBalanceCheck(workspaceId, context.currency, this.prisma);
  }

  async updateBalanceCheck(
    workspaceId: string,
    userId: string,
    body: UpdateSavingsBalanceDto,
  ): Promise<SavingsBalanceCheckResult> {
    const amountCents = toBigIntCents(body.amount);
    return this.runSerializable(async (tx) => {
      const context = await this.context(workspaceId, tx);
      const summary = await this.summarizePool(
        workspaceId,
        context.currency,
        tx,
      );
      const checkedAt = new Date();
      const snapshot = await tx.savingsBalanceSnapshot.upsert({
        where: { workspaceId },
        update: {
          amount: amountCents,
          poolTotalAtCheck: summary.poolTotalCents,
          currency: context.currency,
          checkedAt,
        },
        create: {
          workspaceId,
          amount: amountCents,
          poolTotalAtCheck: summary.poolTotalCents,
          currency: context.currency,
          checkedAt,
        },
      });
      await this.auditService.record(
        {
          action: AUDIT_ACTIONS.SAVINGS_BALANCE_UPDATED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.WORKSPACE,
          entityId: workspaceId,
          metadata: {
            amount: snapshot.amount.toString(),
            pool_total_at_check: snapshot.poolTotalAtCheck.toString(),
            currency: snapshot.currency,
            checked_at: snapshot.checkedAt.toISOString(),
          },
        },
        tx,
      );
      return evaluateBalanceCheck(context.currency, summary, snapshot);
    });
  }

  async clearBalanceCheck(workspaceId: string, userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const context = await this.context(workspaceId, tx);
      const deleted = await tx.savingsBalanceSnapshot.deleteMany({
        where: { workspaceId },
      });
      if (deleted.count > 0) {
        await this.auditService.record(
          {
            action: AUDIT_ACTIONS.SAVINGS_BALANCE_CLEARED,
            workspaceId,
            userId,
            entityType: AUDIT_ENTITY_TYPES.WORKSPACE,
            entityId: workspaceId,
            metadata: {
              reason: "user_cleared",
              currency: context.currency,
            },
          },
          tx,
        );
      }
    });
  }

  async createSplitDeposit(
    workspaceId: string,
    userId: string,
    body: SplitDepositDto,
  ) {
    const normalizedItems = body.items.map((item) => ({
      goalId: item.goal_id.trim(),
      amountCents: toCents(item.amount),
    }));
    const uniqueIds = new Set(normalizedItems.map((item) => item.goalId));
    if (uniqueIds.size !== normalizedItems.length) {
      throw new BadRequestException(DUPLICATE_GOAL_ID);
    }
    const itemsTotalCents = normalizedItems.reduce(
      (sum, item) => sum + BigInt(item.amountCents),
      0n,
    );
    if (body.total_amount !== undefined) {
      const expectedTotalCents = toBigIntCents(body.total_amount);
      if (expectedTotalCents !== itemsTotalCents) {
        throw new BadRequestException(SPLIT_TOTAL_MISMATCH);
      }
    }
    const note = normalizeNote(body.note);
    const sortedIds = [...uniqueIds].sort();

    return this.runSerializable(async (tx) => {
      const context = await this.context(workspaceId, tx);
      const operationDate = parseOperationDate(body.date, context.today);

      await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT "id" FROM "goals" WHERE "workspace_id" = ${workspaceId} AND "id" = ANY(${sortedIds}::text[]) ORDER BY "id" ASC FOR UPDATE`,
      );

      const goals = await tx.goal.findMany({
        where: { workspaceId, id: { in: sortedIds } },
        select: { id: true, currency: true, archivedAt: true },
      });
      const goalsById = new Map(goals.map((goal) => [goal.id, goal]));

      for (const item of normalizedItems) {
        const target = goalsById.get(item.goalId);
        if (!target) {
          throw new NotFoundException(GOAL_NOT_FOUND);
        }
        assertMutable(target);
        if (target.currency !== context.currency) {
          throw new BadRequestException(GOAL_CURRENCY_MISMATCH);
        }
      }

      const createdOperations: GoalOperation[] = [];
      for (const item of normalizedItems) {
        const created = await tx.goalOperation.create({
          data: {
            workspaceId,
            goalId: item.goalId,
            type: "deposit",
            amount: item.amountCents,
            date: operationDate,
            note,
          },
        });
        createdOperations.push(created);
      }

      await this.auditService.record(
        {
          action: AUDIT_ACTIONS.GOAL_SPLIT_DEPOSIT_CREATED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.GOAL_OPERATION,
          entityId: createdOperations[0]?.id ?? null,
          metadata: {
            date: dateString(operationDate),
            note,
            currency: context.currency,
            total_amount: itemsTotalCents.toString(),
            item_count: createdOperations.length,
            items: createdOperations.map((operation) => ({
              operation_id: operation.id,
              goal_id: operation.goalId,
              amount: operation.amount,
            })),
          },
        },
        tx,
      );

      return {
        date: dateString(operationDate),
        note,
        total_amount: bigIntCentsToDisplayAmount(itemsTotalCents),
        operations: createdOperations.map(mapOperation),
      };
    });
  }

  async create(workspaceId: string, userId: string, body: CreateGoalDto) {
    const initialAmount = toCents(body.initial_amount ?? 0);
    const targetAmount =
      body.target_amount === undefined || body.target_amount === null
        ? null
        : toCents(body.target_amount);
    const hasTargetDate =
      body.target_date !== undefined && body.target_date !== null;

    if (hasTargetDate && targetAmount === null) {
      throw new BadRequestException(TARGET_DATE_REQUIRES_AMOUNT);
    }

    const { goal, context } = await this.runSerializable(async (tx) => {
      const context = await this.context(workspaceId, tx);
      const targetDate = hasTargetDate
        ? parseTargetDate(body.target_date!, context.today)
        : null;
      const planStartMonth =
        targetAmount !== null && targetDate !== null
          ? startOfUtcMonth(
              body.include_current_month
                ? context.today
                : addUtcMonthsClamped(context.today, 1),
            )
          : null;
      const created = await tx.goal.create({
        data: {
          workspaceId,
          name: normalizeName(body.name),
          targetAmount,
          initialAmount,
          currency: context.currency,
          targetDate,
          planStartMonth,
        },
        include: { operations: true },
      });
      await this.auditService.record(
        {
          action: AUDIT_ACTIONS.GOAL_CREATED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.GOAL,
          entityId: created.id,
          metadata: goalAudit(created),
        },
        tx,
      );
      return { goal: created, context };
    });
    return mapGoal(goal, context.today, true);
  }

  async update(
    workspaceId: string,
    userId: string,
    goalId: string,
    body: UpdateGoalDto,
  ) {
    if (
      body.name === undefined &&
      body.target_amount === undefined &&
      body.initial_amount === undefined &&
      body.target_date === undefined
    ) {
      throw new BadRequestException("At least one field is required");
    }

    const { goal, context } = await this.runSerializable(async (tx) => {
      const context = await this.context(workspaceId, tx);
      const previous = await this.findGoal(workspaceId, goalId, tx);
      assertMutable(previous);
      const initialAmount =
        body.initial_amount === undefined
          ? previous.initialAmount
          : toCents(body.initial_amount);
      if (balanceCents(previous.operations, initialAmount) < 0) {
        throw new ConflictException(NEGATIVE_BALANCE);
      }

      const nextTargetAmount =
        body.target_amount === undefined
          ? previous.targetAmount
          : body.target_amount === null
            ? null
            : toCents(body.target_amount);

      let nextTargetDate = previous.targetDate;
      if (body.target_date !== undefined) {
        if (body.target_date === null) {
          nextTargetDate = null;
        } else if (
          previous.targetDate !== null &&
          body.target_date === dateString(previous.targetDate)
        ) {
          nextTargetDate = previous.targetDate;
        } else {
          nextTargetDate = parseTargetDate(body.target_date, context.today);
        }
      }

      if (nextTargetDate !== null && nextTargetAmount === null) {
        throw new BadRequestException(TARGET_DATE_REQUIRES_AMOUNT);
      }

      const shouldHavePlanStart =
        nextTargetAmount !== null && nextTargetDate !== null;
      const nextPlanStartMonth = shouldHavePlanStart
        ? (previous.planStartMonth ??
          startOfUtcMonth(
            body.include_current_month
              ? context.today
              : addUtcMonthsClamped(context.today, 1),
          ))
        : null;

      const planStartChanged =
        (previous.planStartMonth?.getTime() ?? null) !==
        (nextPlanStartMonth?.getTime() ?? null);

      const updated = await tx.goal.update({
        where: { workspaceId_id: { workspaceId, id: goalId } },
        data: {
          ...(body.name === undefined
            ? {}
            : { name: normalizeName(body.name) }),
          ...(body.target_amount === undefined
            ? {}
            : { targetAmount: nextTargetAmount }),
          ...(body.initial_amount === undefined ? {} : { initialAmount }),
          ...(body.target_date === undefined
            ? {}
            : { targetDate: nextTargetDate }),
          ...(planStartChanged ? { planStartMonth: nextPlanStartMonth } : {}),
        },
        include: { operations: true },
      });
      await this.auditService.record(
        {
          action: AUDIT_ACTIONS.GOAL_UPDATED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.GOAL,
          entityId: goalId,
          metadata: {
            previous: goalAudit(previous),
            current: goalAudit(updated),
          },
        },
        tx,
      );
      return { goal: updated, context };
    });
    return mapGoal(goal, context.today, true);
  }

  async setArchived(
    workspaceId: string,
    userId: string,
    goalId: string,
    archived: boolean,
  ) {
    const context = await this.context(workspaceId);
    const goal = await this.prisma.$transaction(async (tx) => {
      const previous = await this.findGoal(workspaceId, goalId, tx);
      if (Boolean(previous.archivedAt) === archived) return previous;
      const updated = await tx.goal.update({
        where: { workspaceId_id: { workspaceId, id: goalId } },
        data: { archivedAt: archived ? new Date() : null },
        include: { operations: true },
      });
      await this.auditService.record(
        {
          action: archived
            ? AUDIT_ACTIONS.GOAL_ARCHIVED
            : AUDIT_ACTIONS.GOAL_RESTORED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.GOAL,
          entityId: goalId,
          metadata: goalAudit(updated),
        },
        tx,
      );
      return updated;
    });
    return mapGoal(goal, context.today, true);
  }

  async delete(
    workspaceId: string,
    userId: string,
    goalId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const goal = await this.findGoal(workspaceId, goalId, tx);
      await tx.goal.delete({
        where: { workspaceId_id: { workspaceId, id: goalId } },
      });
      await this.auditService.record(
        {
          action: AUDIT_ACTIONS.GOAL_DELETED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.GOAL,
          entityId: goalId,
          metadata: {
            ...goalAudit(goal),
            operation_count: goal.operations.length,
          },
        },
        tx,
      );
    });
  }

  async createOperation(
    workspaceId: string,
    userId: string,
    goalId: string,
    body: GoalOperationDto,
  ) {
    const context = await this.context(workspaceId);
    const operation = await this.runSerializable(async (tx) => {
      const goal = await this.findGoal(workspaceId, goalId, tx);
      assertMutable(goal);
      const date = parseOperationDate(body.date, context.today);
      const amount = toCents(body.amount);
      if (
        body.type === "withdrawal" &&
        balanceCents(goal.operations, goal.initialAmount) - amount < 0
      ) {
        throw new ConflictException(NEGATIVE_BALANCE);
      }
      const created = await tx.goalOperation.create({
        data: {
          workspaceId,
          goalId,
          type: body.type,
          amount,
          date,
          note: normalizeNote(body.note),
        },
      });
      await this.auditOperation(
        AUDIT_ACTIONS.GOAL_OPERATION_CREATED,
        created,
        userId,
        tx,
      );
      return created;
    });
    return mapOperation(operation);
  }

  async updateOperation(
    workspaceId: string,
    userId: string,
    goalId: string,
    operationId: string,
    body: GoalOperationDto,
  ) {
    const context = await this.context(workspaceId);
    const operation = await this.runSerializable(async (tx) => {
      const goal = await this.findGoal(workspaceId, goalId, tx);
      assertMutable(goal);
      const previous = goal.operations.find((item) => item.id === operationId);
      if (!previous) throw new NotFoundException("Goal operation not found");
      const nextOperations = goal.operations.filter(
        (item) => item.id !== operationId,
      );
      const nextAmount = toCents(body.amount);
      const prospective =
        balanceCents(nextOperations, goal.initialAmount) +
        (body.type === "deposit" ? nextAmount : -nextAmount);
      if (prospective < 0) throw new ConflictException(NEGATIVE_BALANCE);
      const updated = await tx.goalOperation.update({
        where: { workspaceId_id: { workspaceId, id: operationId } },
        data: {
          type: body.type,
          amount: nextAmount,
          date: parseOperationDate(body.date, context.today),
          note: normalizeNote(body.note),
        },
      });
      await this.auditService.record(
        {
          action: AUDIT_ACTIONS.GOAL_OPERATION_UPDATED,
          workspaceId,
          userId,
          entityType: AUDIT_ENTITY_TYPES.GOAL_OPERATION,
          entityId: operationId,
          metadata: {
            previous: operationAudit(previous),
            current: operationAudit(updated),
          },
        },
        tx,
      );
      return updated;
    });
    return mapOperation(operation);
  }

  async deleteOperation(
    workspaceId: string,
    userId: string,
    goalId: string,
    operationId: string,
  ): Promise<void> {
    await this.runSerializable(async (tx) => {
      const goal = await this.findGoal(workspaceId, goalId, tx);
      assertMutable(goal);
      const operation = goal.operations.find((item) => item.id === operationId);
      if (!operation) throw new NotFoundException("Goal operation not found");
      const remaining = goal.operations.filter(
        (item) => item.id !== operationId,
      );
      if (balanceCents(remaining, goal.initialAmount) < 0) {
        throw new ConflictException(NEGATIVE_BALANCE);
      }
      await tx.goalOperation.delete({
        where: { workspaceId_id: { workspaceId, id: operationId } },
      });
      await this.auditOperation(
        AUDIT_ACTIONS.GOAL_OPERATION_DELETED,
        operation,
        userId,
        tx,
      );
    });
  }

  private async computeBalanceCheck(
    workspaceId: string,
    currency: string,
    prisma: Prisma.TransactionClient | PrismaService,
  ): Promise<SavingsBalanceCheckResult> {
    const [summary, snapshot] = await Promise.all([
      this.summarizePool(workspaceId, currency, prisma),
      prisma.savingsBalanceSnapshot.findUnique({ where: { workspaceId } }),
    ]);
    return evaluateBalanceCheck(currency, summary, snapshot);
  }

  private async summarizePool(
    workspaceId: string,
    currency: string,
    prisma: Prisma.TransactionClient | PrismaService,
  ) {
    const goals = await prisma.goal.findMany({
      where: { workspaceId, archivedAt: null },
      select: {
        targetAmount: true,
        initialAmount: true,
        currency: true,
        operations: {
          select: {
            type: true,
            amount: true,
          },
        },
      },
    });

    let poolTotalCents = 0n;
    let completedCount = 0;
    let completedTotalCents = 0n;
    let excludedOtherCurrencyCount = 0;

    for (const goal of goals) {
      if (goal.currency !== currency) {
        excludedOtherCurrencyCount += 1;
        continue;
      }
      const deposited = sumOperationsBigInt(goal.operations, "deposit");
      const withdrawn = sumOperationsBigInt(goal.operations, "withdrawal");
      const currentCents = BigInt(goal.initialAmount) + deposited - withdrawn;
      poolTotalCents += currentCents;
      if (
        goal.targetAmount !== null &&
        currentCents >= BigInt(goal.targetAmount)
      ) {
        completedCount += 1;
        completedTotalCents += currentCents;
      }
    }

    return {
      poolTotalCents,
      completedCount,
      completedTotalCents,
      excludedOtherCurrencyCount,
    };
  }

  private async context(workspaceId: string, tx?: Prisma.TransactionClient) {
    const workspace = await this.workspaceService.getWorkspaceById(
      workspaceId,
      tx,
    );
    return {
      currency: workspace.baseCurrency,
      today: dateInTimeZone(new Date(), workspace.timezone),
    };
  }

  private async findGoal(
    workspaceId: string,
    goalId: string,
    prisma: Prisma.TransactionClient | PrismaService,
  ): Promise<GoalWithOperations> {
    const goal = await prisma.goal.findUnique({
      where: { workspaceId_id: { workspaceId, id: goalId } },
      include: {
        operations: { orderBy: [{ date: "desc" }, { createdAt: "desc" }] },
      },
    });
    if (!goal) throw new NotFoundException(GOAL_NOT_FOUND);
    return goal;
  }

  private auditOperation(
    action:
      | typeof AUDIT_ACTIONS.GOAL_OPERATION_CREATED
      | typeof AUDIT_ACTIONS.GOAL_OPERATION_DELETED,
    operation: GoalOperation,
    userId: string,
    prisma: Prisma.TransactionClient,
  ) {
    return this.auditService.record(
      {
        action,
        workspaceId: operation.workspaceId,
        userId,
        entityType: AUDIT_ENTITY_TYPES.GOAL_OPERATION,
        entityId: operation.id,
        metadata: operationAudit(operation),
      },
      prisma,
    );
  }

  private async runSerializable<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; attempt <= SERIALIZABLE_RETRY_LIMIT; attempt += 1) {
      try {
        return await this.prisma.$transaction(callback, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (!isSerializationConflict(error)) {
          throw error;
        }
        if (attempt === SERIALIZABLE_RETRY_LIMIT) {
          throw new ConflictException(SERIALIZATION_CONFLICT_MESSAGE);
        }
      }
    }

    throw new ConflictException(SERIALIZATION_CONFLICT_MESSAGE);
  }
}

function evaluateBalanceCheck(
  currency: string,
  summary: {
    poolTotalCents: bigint;
    completedCount: number;
    completedTotalCents: bigint;
    excludedOtherCurrencyCount: number;
  },
  snapshot: {
    amount: bigint;
    poolTotalAtCheck: bigint;
    currency: string;
    checkedAt: Date;
  } | null,
): SavingsBalanceCheckResult {
  let state: SavingsBalanceCheckState;
  let difference: number | null = null;

  if (!snapshot) {
    state = "unset";
  } else if (
    snapshot.currency !== currency ||
    summary.poolTotalCents < snapshot.poolTotalAtCheck ||
    (summary.poolTotalCents > snapshot.amount &&
      summary.poolTotalCents > snapshot.poolTotalAtCheck)
  ) {
    state = "stale";
  } else {
    const diffCents = snapshot.amount - summary.poolTotalCents;
    difference = bigIntCentsToDisplayAmount(diffCents);
    if (diffCents > 0n) {
      state = "unassigned";
    } else if (diffCents === 0n) {
      state = "matched";
    } else {
      state = "over_allocated";
    }
  }

  return {
    currency,
    pool_total: bigIntCentsToDisplayAmount(summary.poolTotalCents),
    completed_count: summary.completedCount,
    completed_total: bigIntCentsToDisplayAmount(summary.completedTotalCents),
    excluded_other_currency_count: summary.excludedOtherCurrencyCount,
    actual_balance: snapshot
      ? bigIntCentsToDisplayAmount(snapshot.amount)
      : null,
    pool_total_at_check: snapshot
      ? bigIntCentsToDisplayAmount(snapshot.poolTotalAtCheck)
      : null,
    checked_at: snapshot ? snapshot.checkedAt.toISOString() : null,
    difference,
    state,
  };
}

function mapGoal(
  goal: GoalWithOperations,
  today: Date,
  includeOperations: boolean,
) {
  const deposited = sumOperations(goal.operations, "deposit");
  const withdrawn = sumOperations(goal.operations, "withdrawal");
  const plan = calculateGoalPlan({
    targetAmountCents: goal.targetAmount,
    initialAmountCents: goal.initialAmount,
    depositedAmountCents: deposited,
    withdrawnAmountCents: withdrawn,
    targetDate: goal.targetDate,
    planStartMonth: goal.planStartMonth,
    today,
  });
  return {
    id: goal.id,
    workspace_id: goal.workspaceId,
    name: goal.name,
    target_amount:
      goal.targetAmount === null
        ? null
        : centsToDisplayAmount(goal.targetAmount),
    initial_amount: centsToDisplayAmount(goal.initialAmount),
    currency: goal.currency,
    target_date: goal.targetDate === null ? null : dateString(goal.targetDate),
    plan_start_month:
      goal.planStartMonth === null
        ? null
        : dateString(goal.planStartMonth).slice(0, 7),
    archived_at: goal.archivedAt,
    current_amount: centsToDisplayAmount(plan.currentAmountCents),
    remaining_amount:
      plan.remainingAmountCents === null
        ? null
        : centsToDisplayAmount(plan.remainingAmountCents),
    progress_percentage: plan.progressPercentage,
    remaining_months: plan.remainingMonths,
    recommended_monthly_amount:
      plan.recommendedMonthlyAmountCents === null
        ? null
        : centsToDisplayAmount(plan.recommendedMonthlyAmountCents),
    status: plan.status,
    ...(includeOperations
      ? { operations: goal.operations.map(mapOperation) }
      : {}),
    created_at: goal.createdAt,
    updated_at: goal.updatedAt,
  };
}

function mapOperation(operation: GoalOperation) {
  return {
    id: operation.id,
    goal_id: operation.goalId,
    type: operation.type,
    amount: centsToDisplayAmount(operation.amount),
    date: dateString(operation.date),
    note: operation.note,
    created_at: operation.createdAt,
    updated_at: operation.updatedAt,
  };
}

function parseTargetDate(value: string, today: Date): Date {
  const date = parseDate(value, "Target date");
  const min = addUtcMonthsClamped(today, 1);
  const max = addUtcMonthsClamped(today, 120);
  if (date < min || date > max) throw new BadRequestException(DATE_RANGE);
  return date;
}

function parseOperationDate(value: string, today: Date): Date {
  const date = parseDate(value, "Operation date");
  if (date > today)
    throw new BadRequestException("Operation date cannot be in the future");
  return date;
}

function parseDate(value: string, field: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${field} must use YYYY-MM-DD format`);
  }
  const date = parseDateOnly(value);
  if (!date) throw new BadRequestException(`${field} must be a valid date`);
  return date;
}

function normalizeName(value: string): string {
  const name = value.trim();
  if (!name) throw new BadRequestException("Goal name is required");
  return name;
}

function normalizeNote(value?: string): string | null {
  const note = value?.trim();
  return note ? note : null;
}

function assertMutable(goal: Pick<Goal, "archivedAt">): void {
  if (goal.archivedAt) throw new ConflictException(GOAL_ARCHIVED);
}

function balanceCents(
  operations: GoalOperation[],
  initialAmount: number,
): number {
  return (
    initialAmount +
    sumOperations(operations, "deposit") -
    sumOperations(operations, "withdrawal")
  );
}

function sumOperations(operations: GoalOperation[], type: string): number {
  return operations.reduce(
    (sum, operation) => sum + (operation.type === type ? operation.amount : 0),
    0,
  );
}

function sumOperationsBigInt(
  operations: ReadonlyArray<{ type: string; amount: number }>,
  type: string,
): bigint {
  return operations.reduce(
    (sum, operation) =>
      sum + (operation.type === type ? BigInt(operation.amount) : 0n),
    0n,
  );
}

function toCents(value: number): number {
  const cents = Math.round(value * 100);
  return Object.is(cents, -0) ? 0 : cents;
}

function toBigIntCents(value: number): bigint {
  const normalized = value.toFixed(2);
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [wholePart = "0", fracPart = "00"] = unsigned.split(".");
  const cents = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, "0"));
  return negative && cents !== 0n ? -cents : cents;
}

function bigIntCentsToDisplayAmount(amountInCents: bigint): number {
  const sign = amountInCents < 0n ? "-" : "";
  const abs = amountInCents < 0n ? -amountInCents : amountInCents;
  const whole = abs / 100n;
  const cents = (abs % 100n).toString().padStart(2, "0");
  return Number(`${sign}${whole}.${cents}`);
}

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isSerializationConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error))
    return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2010" || !("meta" in error)) return false;
  const meta = error.meta as {
    code?: string;
    driverAdapterError?: { cause?: { originalCode?: string } };
  } | null;
  const sqlState = meta?.code;
  const driverSqlState = meta?.driverAdapterError?.cause?.originalCode;
  // Raw row-lock queries expose PostgreSQL serialization/deadlock conflicts through P2010.
  return (
    sqlState === "40001" ||
    sqlState === "40P01" ||
    driverSqlState === "40001" ||
    driverSqlState === "40P01"
  );
}

function goalAudit(goal: Goal) {
  return {
    id: goal.id,
    workspace_id: goal.workspaceId,
    name: goal.name,
    target_amount: goal.targetAmount,
    initial_amount: goal.initialAmount,
    currency: goal.currency,
    target_date: goal.targetDate === null ? null : dateString(goal.targetDate),
    plan_start_month:
      goal.planStartMonth === null ? null : dateString(goal.planStartMonth),
    archived_at: goal.archivedAt?.toISOString() ?? null,
  };
}

function operationAudit(operation: GoalOperation) {
  return {
    id: operation.id,
    goal_id: operation.goalId,
    type: operation.type,
    amount: operation.amount,
    date: dateString(operation.date),
    note: operation.note,
  };
}
