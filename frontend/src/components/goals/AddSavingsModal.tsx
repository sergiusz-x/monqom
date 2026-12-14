import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  FormField,
  Input,
  Modal,
  MoneyInput,
  PendingButton,
  Textarea,
} from "@monqom/ui";
import { goalsApi } from "@/api/contract";
import { useOptionalAuth } from "@/contexts/AuthContext";
import { useSalaryPrivacy } from "@/contexts/SalaryPrivacyContext";
import api from "@/lib/api";
import { getApiErrorMessage } from "@/lib/api-errors";
import { getMonthInTimeZone } from "@/lib/date-only";
import { formatCurrency } from "@/lib/money";
import { queryKeys } from "@/lib/query-client";
import type { Goal } from "@/types/goal";
import { SensitiveSavingsAmount } from "./SensitiveSavingsAmount";

interface MonthlyPlanAllocationSummary {
  goal_id: string | null;
  amount_cents: number;
  remaining_cents: number;
  archived: boolean;
}

interface MonthlyPlanSummary {
  currency: string;
  stale: boolean;
  allocations: MonthlyPlanAllocationSummary[];
}

interface AddSavingsModalProps {
  open: boolean;
  workspaceId: string;
  currency: string;
  timeZone: string;
  maxDate: string;
  goals: Goal[];
  initialTransferCents?: number | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

const PLAN_PREFILL_REVEAL_ID = "split-deposit-monthly-plan";

export function AddSavingsModal({
  open,
  workspaceId,
  currency,
  timeZone,
  maxDate,
  goals,
  initialTransferCents = null,
  onClose,
  onSaved,
}: AddSavingsModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const user = useOptionalAuth()?.user;
  const { isRevealed, reveal, revealAll } = useSalaryPrivacy();

  const [transferTotal, setTransferTotal] = useState<number | null>(
    initialTransferCents,
  );
  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [date, setDate] = useState(maxDate);
  const [note, setNote] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentMonth = getMonthInTimeZone(new Date(), timeZone);
  const planQuery = useQuery({
    queryKey: [...queryKeys.budgets(workspaceId), "plan", currentMonth],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<MonthlyPlanSummary | null>(
        `/workspaces/${encodeURIComponent(workspaceId)}/budgets/plan/${encodeURIComponent(currentMonth)}`,
        { signal },
      );
      return data || null;
    },
    enabled: Boolean(open && workspaceId),
  });

  const nonArchivedSameCurrency = useMemo(
    () =>
      goals.filter((goal) => !goal.archivedAt && goal.currency === currency),
    [currency, goals],
  );
  const activeGoals = useMemo(
    () => nonArchivedSameCurrency.filter((goal) => goal.status !== "completed"),
    [nonArchivedSameCurrency],
  );
  const completedGoals = useMemo(
    () => nonArchivedSameCurrency.filter((goal) => goal.status === "completed"),
    [nonArchivedSameCurrency],
  );
  const hasOtherCurrencyGoals = useMemo(
    () => goals.some((goal) => !goal.archivedAt && goal.currency !== currency),
    [currency, goals],
  );

  const displayedGoals = showCompleted
    ? [...activeGoals, ...completedGoals]
    : activeGoals;

  const eligibleGoalIds = useMemo(
    () => new Set(activeGoals.map((goal) => goal.id)),
    [activeGoals],
  );

  const planAllocatableItems = useMemo(() => {
    const plan = planQuery.data;
    if (!plan || plan.stale || plan.currency !== currency) return [];
    return (plan.allocations ?? []).filter(
      (item): item is MonthlyPlanAllocationSummary & { goal_id: string } =>
        Boolean(item.goal_id) &&
        !item.archived &&
        eligibleGoalIds.has(item.goal_id!) &&
        item.remaining_cents > 0,
    );
  }, [currency, eligibleGoalIds, planQuery.data]);

  const hidePlanAmounts = Boolean(
    user?.hideSalaryAmounts &&
    !revealAll &&
    !isRevealed(PLAN_PREFILL_REVEAL_ID),
  );

  const itemsSumCents = useMemo(
    () =>
      Object.values(amounts).reduce<number>(
        (sum, value) => sum + (value && value > 0 ? value : 0),
        0,
      ),
    [amounts],
  );

  const hasMonthlyPlan = Boolean(
    planQuery.isSuccess &&
    planQuery.data &&
    !planQuery.data.stale &&
    planQuery.data.currency === currency &&
    (planQuery.data.allocations?.some((item) => Boolean(item.goal_id)) ??
      false),
  );

  function handleFillFromPlan() {
    setError(null);
    if (hidePlanAmounts) {
      reveal(PLAN_PREFILL_REVEAL_ID);
      return;
    }
    if (planAllocatableItems.length === 0) {
      setPlanNotice(t("goals.nothingLeftInPlan"));
      return;
    }
    setPlanNotice(null);
    setAmounts((current) => {
      const next = { ...current };
      for (const item of planAllocatableItems) {
        next[item.goal_id] = item.remaining_cents;
      }
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const items = nonArchivedSameCurrency.flatMap((goal) => {
      const value = amounts[goal.id];
      return value && value > 0
        ? [{ goal_id: goal.id, amount: value / 100 }]
        : [];
    });

    if (items.length === 0) {
      setError(t("goals.selectAtLeastOneGoal"));
      return;
    }

    if (
      transferTotal !== null &&
      transferTotal > 0 &&
      itemsSumCents !== transferTotal
    ) {
      setError(t("goals.splitTotalMismatch"));
      return;
    }

    setSaving(true);
    try {
      await goalsApi.goalsControllerCreateSplitDeposit(workspaceId, {
        date,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(transferTotal !== null && transferTotal > 0
          ? { total_amount: transferTotal / 100 }
          : {}),
        items,
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.goals(workspaceId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.budgets(workspaceId),
        }),
      ]);
      await onSaved(t("goals.splitDepositSaved"));
    } catch (nextError) {
      setError(getApiErrorMessage(nextError) || t("goals.operationSaveError"));
    } finally {
      setSaving(false);
    }
  }

  const transferRemainingCents =
    transferTotal !== null && transferTotal > 0
      ? transferTotal - itemsSumCents
      : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      preventClose={saving}
      ariaLabelledBy="add-savings-modal-title"
      contentClassName="max-w-xl"
    >
      <form
        onSubmit={(event) => void submit(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <div className="space-y-1">
          <h2 id="add-savings-modal-title" className="text-lg font-semibold">
            {t("goals.splitDepositTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("goals.splitDepositDescription")}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("goals.transferTotalOptional")}>
            <MoneyInput
              currency={currency}
              minorUnits={transferTotal}
              onMinorUnitsChange={setTransferTotal}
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
        </div>

        {hasMonthlyPlan ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleFillFromPlan}
            >
              {hidePlanAmounts
                ? t("goals.revealMonthlyPlanToFill")
                : t("goals.fillFromMonthlyPlan")}
            </Button>
            {planNotice ? (
              <span className="text-xs text-muted-foreground">
                {planNotice}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {displayedGoals.map((goal) => {
            const minor = amounts[goal.id] ?? null;
            const currentCents = Math.round(goal.currentAmount * 100);
            const targetCents =
              goal.targetAmount !== null
                ? Math.round(goal.targetAmount * 100)
                : null;
            const exceedsTarget =
              targetCents !== null &&
              minor !== null &&
              minor > 0 &&
              currentCents + minor > targetCents;

            return (
              <div
                key={goal.id}
                className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{goal.name}</p>
                  <p className="flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
                    <SensitiveSavingsAmount
                      revealId={`split-goal-current-${goal.id}`}
                      value={formatCurrency(goal.currentAmount, goal.currency)}
                    />
                    {goal.targetAmount !== null ? (
                      <>
                        <span aria-hidden="true">/</span>
                        <SensitiveSavingsAmount
                          revealId={`split-goal-target-${goal.id}`}
                          value={formatCurrency(
                            goal.targetAmount,
                            goal.currency,
                          )}
                        />
                      </>
                    ) : null}
                  </p>
                  {exceedsTarget ? (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      {t("goals.exceedsGoalTarget")}
                    </p>
                  ) : null}
                </div>
                <div className="w-full sm:w-44 shrink-0">
                  <FormField
                    id={`split-goal-${goal.id}`}
                    label={goal.name}
                    className="[&>label]:sr-only space-y-0"
                  >
                    <MoneyInput
                      currency={currency}
                      minorUnits={minor}
                      onMinorUnitsChange={(nextValue) =>
                        setAmounts((prev) => ({
                          ...prev,
                          [goal.id]: nextValue,
                        }))
                      }
                    />
                  </FormField>
                </div>
              </div>
            );
          })}
        </div>

        {completedGoals.length > 0 ? (
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowCompleted((value) => !value)}
            >
              {t("goals.showCompletedGoals", { count: completedGoals.length })}
            </Button>
          </div>
        ) : null}

        {hasOtherCurrencyGoals ? (
          <p className="text-xs text-muted-foreground">
            {t("goals.otherCurrencySplitNote")}
          </p>
        ) : null}

        <FormField label={t("goals.note")}>
          <Textarea
            rows={2}
            maxLength={500}
            value={note}
            placeholder={t("goals.notePlaceholder")}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>

        {error ? <Alert variant="error">{error}</Alert> : null}

        <div className="sticky bottom-0 flex flex-col gap-3 border-t border-border bg-card pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5 text-sm">
            <div className="flex items-baseline gap-1.5">
              <span className="text-muted-foreground">
                {t("goals.allocatedSummary")}
              </span>
              <span className="font-semibold tabular-nums">
                {formatCurrency(itemsSumCents / 100, currency)}
              </span>
            </div>
            {transferRemainingCents !== null ? (
              <div
                className={
                  transferRemainingCents < 0
                    ? "text-xs text-amber-700 dark:text-amber-300"
                    : "text-xs text-muted-foreground"
                }
              >
                {transferRemainingCents < 0
                  ? t("goals.overTransferHelper")
                  : t("goals.remainingToAssignHelper")}{" "}
                <span className="font-medium tabular-nums">
                  {formatCurrency(
                    Math.abs(transferRemainingCents) / 100,
                    currency,
                  )}
                </span>
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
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
        </div>
      </form>
    </Modal>
  );
}
