import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import {
  Archive,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  ActionMenu,
  Alert,
  AsyncState,
  Button,
  Card,
  ConfirmationDialog,
  FormField,
  Input,
  Modal,
  MoneyInput,
  PendingButton,
  ProgressBar,
  SegmentedControl,
  SectionCard,
  Textarea,
} from "@monqom/ui";
import { goalsApi } from "@/api/contract";
import { getApiErrorMessage } from "@/lib/api-errors";
import { todayInTimeZone } from "@/lib/goals";
import { formatLongDate, getMonthInTimeZone } from "@/lib/date-only";
import api from "@/lib/api";
import { formatCurrency } from "@/lib/money";
import { queryKeys } from "@/lib/query-client";
import { useGoal } from "@/hooks/useGoals";
import { useOptionalAuth } from "@/contexts/AuthContext";
import { useSalaryPrivacy } from "@/contexts/SalaryPrivacyContext";
import { useToast } from "@/hooks/useToast";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageContainer, PageHeader } from "@/components/layout/PageLayout";
import { GoalStatusBadge } from "@/components/goals/GoalStatusBadge";
import { SensitiveSavingsAmount } from "@/components/goals/SensitiveSavingsAmount";
import { WorkspaceErrorState } from "@/components/WorkspaceErrorState";
import { cn } from "@/lib/utils";
import type { GoalOperation, GoalOperationType } from "@/types/goal";

export default function GoalDetailPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { goalId = "" } = useParams();
  const {
    workspaceId,
    workspace,
    isLoading: workspaceLoading,
    error: workspaceError,
    refetch: retryWorkspace,
  } = useWorkspace();
  const queryClient = useQueryClient();
  const { goal, isLoading, error, retry } = useGoal(workspaceId ?? "", goalId);
  const currentMonth = getMonthInTimeZone(
    new Date(),
    workspace?.timezone ?? "UTC",
  );
  const planQuery = useQuery({
    queryKey: [...queryKeys.budgets(workspaceId ?? ""), "plan", currentMonth],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{
        currency: string;
        allocations: { goal_id: string | null; amount_cents: number }[];
      } | null>(
        `/workspaces/${encodeURIComponent(workspaceId ?? "")}/budgets/plan/${encodeURIComponent(currentMonth)}`,
        { signal },
      );
      // An empty HTTP response is decoded as an empty string by Axios.
      return data || null;
    },
    enabled: Boolean(workspaceId && workspace),
  });
  const { showToast } = useToast(3000);
  const { revealAll } = useSalaryPrivacy();
  const hidePlanAmount = Boolean(
    useOptionalAuth()?.user?.hideSalaryAmounts && !revealAll,
  );
  const [operationDialog, setOperationDialog] = useState<{
    type: GoalOperationType;
    operation?: GoalOperation;
  } | null>(null);
  const [confirm, setConfirm] = useState<"archive" | "delete" | null>(null);
  const [operationToDelete, setOperationToDelete] =
    useState<GoalOperation | null>(null);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function refresh() {
    if (!workspaceId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.goals(workspaceId) }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.budgets(workspaceId),
      }),
    ]);
  }

  async function archiveOrRestore() {
    if (!workspaceId || !goal) return;
    setPending(true);
    setActionError(null);
    const restoring = Boolean(goal.archivedAt);
    try {
      if (restoring) {
        await goalsApi.goalsControllerRestore(goal.id, workspaceId);
      } else {
        await goalsApi.goalsControllerArchive(goal.id, workspaceId);
      }
      await refresh();
      showToast(
        t(restoring ? "goals.restoredSuccess" : "goals.archivedSuccess"),
      );
      setConfirm(null);
    } catch (nextError) {
      setActionError(getApiErrorMessage(nextError));
    } finally {
      setPending(false);
    }
  }

  async function deleteGoal() {
    if (!workspaceId || !goal) return;
    setPending(true);
    setActionError(null);
    try {
      await goalsApi.goalsControllerDelete(goal.id, workspaceId);
      await refresh();
      showToast(t("goals.deletedSuccess"));
      navigate("/goals");
    } catch (nextError) {
      setActionError(getApiErrorMessage(nextError));
      setPending(false);
    }
  }

  async function deleteOperation() {
    if (!workspaceId || !goal || !operationToDelete) return;
    setPending(true);
    setActionError(null);
    try {
      await goalsApi.goalsControllerDeleteOperation(
        goal.id,
        operationToDelete.id,
        workspaceId,
      );
      await refresh();
      showToast(t("goals.operationDeleted"));
      setOperationToDelete(null);
    } catch (nextError) {
      setActionError(getApiErrorMessage(nextError));
    } finally {
      setPending(false);
    }
  }

  if (workspaceLoading)
    return (
      <PageContainer>
        <AsyncState
          status="loading"
          message={t("common.loading")}
          skeletonRows={6}
        />
      </PageContainer>
    );
  if (workspaceError || !workspaceId || !workspace)
    return (
      <PageContainer>
        <WorkspaceErrorState
          message={workspaceError ?? t("common.noWorkspace")}
          onRetry={workspaceError ? () => void retryWorkspace() : undefined}
        />
      </PageContainer>
    );
  if (isLoading)
    return (
      <PageContainer>
        <AsyncState
          status="loading"
          message={t("common.loading")}
          skeletonRows={6}
        />
      </PageContainer>
    );
  if (error || !goal)
    return (
      <PageContainer>
        <AsyncState
          status="error"
          message={error ?? t("apiErrors.notFound")}
          onRetry={() => void retry()}
        />
      </PageContainer>
    );

  const headerDescription = goal.targetDate
    ? t("goals.due", {
        date: formatLongDate(goal.targetDate, i18n.language),
      })
    : goal.targetAmount !== null
      ? t("goals.noDeadline")
      : t("goals.openFundLabel");

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        beforeTitle={
          <Link
            to="/goals"
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={16} aria-hidden="true" /> {t("goals.back")}
          </Link>
        }
        title={goal.name}
        description={headerDescription}
        actions={
          <ActionMenu
            ariaLabel={t("goals.actions")}
            items={[
              ...(!goal.archivedAt
                ? [
                    {
                      id: "edit",
                      label: t("goals.edit"),
                      icon: Pencil,
                      onSelect: () => navigate(`/goals/${goal.id}/edit`),
                    },
                  ]
                : []),
              {
                id: goal.archivedAt ? "restore" : "archive",
                label: t(goal.archivedAt ? "goals.restore" : "goals.archive"),
                icon: goal.archivedAt ? RotateCcw : Archive,
                onSelect: () =>
                  goal.archivedAt
                    ? void archiveOrRestore()
                    : setConfirm("archive"),
              },
              {
                id: "delete",
                label: t("goals.delete"),
                icon: Trash2,
                tone: "destructive",
                onSelect: () => setConfirm("delete"),
              },
            ]}
          />
        }
      />

      {goal.status === "completed" && !goal.archivedAt ? (
        <Alert
          variant="success"
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{t("goals.completedLifecycleHint")}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => setConfirm("archive")}
          >
            {t("goals.archiveGoalCta")}
          </Button>
        </Alert>
      ) : null}

      {actionError ? <Alert variant="error">{actionError}</Alert> : null}

      <SectionCard className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <GoalStatusBadge status={goal.status} />
          {goal.progressPercentage !== null ? (
            <span className="text-sm font-medium tabular-nums text-muted-foreground">
              {goal.progressPercentage}%
            </span>
          ) : null}
        </div>
        <div>
          <p className="text-sm text-muted-foreground">
            {t("goals.currentBalance")}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <p className="text-3xl font-semibold tabular-nums sm:text-4xl">
              <SensitiveSavingsAmount
                revealId={`goal-detail-current-${goal.id}`}
                value={formatCurrency(goal.currentAmount, goal.currency)}
              />
            </p>
            {goal.targetAmount !== null ? (
              <p className="flex items-baseline gap-1 text-sm text-muted-foreground">
                <span aria-hidden="true">/</span>
                <SensitiveSavingsAmount
                  revealId={`goal-detail-target-${goal.id}`}
                  value={formatCurrency(goal.targetAmount, goal.currency)}
                  className="tabular-nums"
                />
              </p>
            ) : null}
          </div>
          {goal.targetAmount !== null ? (
            <ProgressBar
              value={goal.progressPercentage ?? 0}
              className="mt-4 h-2.5"
              ariaLabel={t("goals.progressLabel", {
                name: goal.name,
                percent: goal.progressPercentage ?? 0,
              })}
            />
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              {t("goals.openFundSummary")}
            </p>
          )}
        </div>
        {!goal.archivedAt ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setOperationDialog({ type: "deposit" })}>
              <Plus aria-hidden="true" /> {t("goals.addOperationButton")}
            </Button>
            <Button
              variant="outline"
              onClick={() => setOperationDialog({ type: "withdrawal" })}
            >
              {t("goals.withdrawMoney")}
            </Button>
          </div>
        ) : null}
        <div className="grid gap-5 border-t border-border pt-5 sm:grid-cols-2 sm:divide-x sm:divide-border">
          <div>
            {goal.remainingAmount !== null ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {t("goals.remaining")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  <SensitiveSavingsAmount
                    revealId={`goal-detail-remaining-${goal.id}`}
                    value={formatCurrency(goal.remainingAmount, goal.currency)}
                  />
                </p>
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  {t("goals.targetSummary")}
                </p>
                <p className="mt-1 text-lg font-semibold">
                  {t("goals.openFundNoCeiling")}
                </p>
              </>
            )}
          </div>
          {goal.status === "active" ? (
            <div className="sm:pl-5">
              {goal.targetAmount === null ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    {t("goals.openFundLabel")}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("goals.openFundDescription")}
                  </p>
                </>
              ) : goal.targetDate === null ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    {t("goals.noDeadline")}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("goals.targetOnlyHint")}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    {t("goals.monthlyNeeded")}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    {goal.recommendedMonthlyAmount === null ? (
                      "-"
                    ) : (
                      <SensitiveSavingsAmount
                        revealId={`goal-detail-monthly-${goal.id}`}
                        value={formatCurrency(
                          goal.recommendedMonthlyAmount,
                          goal.currency,
                        )}
                      />
                    )}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("goals.months", { count: goal.remainingMonths ?? 0 })}
                  </p>
                </>
              )}
            </div>
          ) : goal.status === "overdue" ? (
            <div className="sm:pl-5">
              <p className="text-sm text-muted-foreground">
                {t("goals.deadlinePassed")}
              </p>
              {!goal.archivedAt ? (
                <Link
                  className="text-sm text-primary underline"
                  to={`/goals/${goal.id}/edit`}
                >
                  {t("goals.changeDeadline")}
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300 sm:pl-5">
              {t("goals.completedMessage")}
            </p>
          )}
        </div>
      </SectionCard>

      {!goal.archivedAt &&
      goal.status !== "completed" &&
      planQuery.isSuccess &&
      (!planQuery.data || planQuery.data.currency === goal.currency) ? (
        <SectionCard className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">{t("goals.monthPlan")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {hidePlanAmount
                ? t("goals.privatePlan")
                : t("goals.monthPlanned", {
                    amount: formatCurrency(
                      (planQuery.data?.allocations.find(
                        (item) => item.goal_id === goal.id,
                      )?.amount_cents ?? 0) / 100,
                      goal.currency,
                    ),
                  })}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("goals.planHint")}
            </p>
          </div>
          <Button variant="outline" onClick={() => navigate("/budgets")}>
            {t("goals.openBudget")}
          </Button>
        </SectionCard>
      ) : null}

      <SectionCard className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold">{t("goals.operations")}</h2>
        </div>
        {goal.operations?.length ? (
          <div className="space-y-2">
            {goal.operations.map((operation) => (
              <Card
                key={operation.id}
                padding="compact"
                tone="transparent"
                className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      "rounded-lg p-2",
                      operation.type === "deposit"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "bg-destructive/10 text-destructive",
                    )}
                  >
                    {operation.type === "deposit" ? (
                      <ArrowDownLeft aria-hidden="true" />
                    ) : (
                      <ArrowUpRight aria-hidden="true" />
                    )}
                  </span>
                  <div>
                    <p className="font-medium">
                      {t(`goals.${operation.type}`)}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <CalendarDays size={13} aria-hidden="true" />
                      {formatLongDate(operation.date, i18n.language)}
                      {operation.note ? ` · ${operation.note}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 sm:justify-end">
                  <SensitiveSavingsAmount
                    revealId={`goal-op-${operation.id}`}
                    value={`${operation.type === "deposit" ? "+" : "-"}${formatCurrency(operation.amount, goal.currency)}`}
                    className={cn(
                      "font-semibold tabular-nums",
                      operation.type === "deposit"
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-destructive",
                    )}
                  />
                  {!goal.archivedAt ? (
                    <ActionMenu
                      ariaLabel={t("goals.operationActions")}
                      items={[
                        {
                          id: "edit",
                          label: t("goals.editOperation"),
                          icon: Pencil,
                          onSelect: () =>
                            setOperationDialog({
                              type: operation.type,
                              operation,
                            }),
                        },
                        {
                          id: "delete",
                          label: t("goals.deleteOperation"),
                          icon: Trash2,
                          tone: "destructive",
                          onSelect: () => setOperationToDelete(operation),
                        },
                      ]}
                    />
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        ) : goal.initialAmount === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("goals.noOperations")}
          </p>
        ) : null}
        {goal.initialAmount > 0 ? (
          <Card
            tone="muted"
            padding="compact"
            className="flex items-center justify-between gap-4"
          >
            <div>
              <p className="font-medium">{t("goals.openingBalance")}</p>
            </div>
            <SensitiveSavingsAmount
              revealId={`goal-opening-${goal.id}`}
              value={`+${formatCurrency(goal.initialAmount, goal.currency)}`}
              className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300"
            />
          </Card>
        ) : null}
      </SectionCard>

      {operationDialog && workspaceId ? (
        <OperationDialog
          key={operationDialog.operation?.id ?? operationDialog.type}
          open
          workspaceId={workspaceId}
          goalId={goal.id}
          currency={goal.currency}
          maxDate={todayInTimeZone(workspace?.timezone ?? "UTC")}
          type={operationDialog.type}
          operation={operationDialog.operation}
          onClose={() => setOperationDialog(null)}
          onSaved={async () => {
            setOperationDialog(null);
            await refresh();
            showToast(t("goals.operationSaved"));
          }}
        />
      ) : null}
      <ConfirmationDialog
        open={confirm === "archive"}
        title={t("goals.archive")}
        description={t("goals.archiveConfirm", { name: goal.name })}
        confirmLabel={t("goals.archive")}
        cancelLabel={t("common.cancel")}
        pendingLabel={t("common.loading")}
        isPending={pending}
        error={actionError}
        onClose={() => !pending && setConfirm(null)}
        onConfirm={() => void archiveOrRestore()}
      />
      <ConfirmationDialog
        open={confirm === "delete"}
        title={t("goals.delete")}
        description={t("goals.deleteConfirm", { name: goal.name })}
        confirmLabel={t("goals.delete")}
        cancelLabel={t("common.cancel")}
        pendingLabel={t("common.loading")}
        isPending={pending}
        error={actionError}
        onClose={() => !pending && setConfirm(null)}
        onConfirm={() => void deleteGoal()}
      />
      <ConfirmationDialog
        open={Boolean(operationToDelete)}
        title={t("goals.deleteOperation")}
        description={t("goals.deleteOperationConfirm")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        pendingLabel={t("common.loading")}
        isPending={pending}
        error={actionError}
        onClose={() => !pending && setOperationToDelete(null)}
        onConfirm={() => void deleteOperation()}
      />
    </PageContainer>
  );
}

export function OperationDialog({
  open,
  workspaceId,
  goalId,
  currency,
  maxDate,
  type,
  operation,
  onClose,
  onSaved,
}: {
  open: boolean;
  workspaceId: string;
  goalId: string;
  currency: string;
  maxDate: string;
  type: GoalOperationType;
  operation?: GoalOperation;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState<number | null>(
    operation ? Math.round(operation.amount * 100) : null,
  );
  const [operationType, setOperationType] = useState<GoalOperationType>(type);
  const [date, setDate] = useState(operation?.date ?? maxDate);
  const [note, setNote] = useState(operation?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!amount || amount <= 0) return setError(t("goals.invalidTarget"));
    setSaving(true);
    setError(null);
    try {
      const body = { type: operationType, amount: amount / 100, date, note };
      if (operation) {
        await goalsApi.goalsControllerUpdateOperation(
          goalId,
          operation.id,
          workspaceId,
          body,
        );
      } else {
        await goalsApi.goalsControllerCreateOperation(
          goalId,
          workspaceId,
          body,
        );
      }
      await onSaved();
    } catch (nextError) {
      setError(getApiErrorMessage(nextError) || t("goals.operationSaveError"));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      preventClose={saving}
      ariaLabelledBy="goal-operation-title"
      contentClassName="max-w-md"
    >
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <h2 id="goal-operation-title" className="text-lg font-semibold">
          {operation
            ? t("goals.editOperation")
            : t(
                operationType === "deposit"
                  ? "goals.addOperationButton"
                  : "goals.withdrawMoney",
              )}
        </h2>
        {!operation ? (
          <SegmentedControl
            value={operationType}
            ariaLabel={t("goals.operationType")}
            options={(["deposit", "withdrawal"] as const).map((value) => ({
              value,
              label: t(`goals.${value}`),
            }))}
            onChange={setOperationType}
          />
        ) : null}
        <FormField label={t("common.amount")} required>
          <MoneyInput
            currency={currency}
            minorUnits={amount}
            onMinorUnitsChange={setAmount}
          />
        </FormField>
        <FormField label={t("goals.operationDate")} required>
          <Input
            type="date"
            max={maxDate}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </FormField>
        <FormField label={t("goals.note")}>
          <Textarea
            maxLength={500}
            value={note}
            placeholder={t("goals.notePlaceholder")}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <PendingButton
            type="submit"
            isPending={saving}
            pendingLabel={t("goals.saving")}
          >
            {t("common.save")}
          </PendingButton>
        </div>
      </form>
    </Modal>
  );
}
