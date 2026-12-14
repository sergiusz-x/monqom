import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";

import {
  Alert,
  Button,
  FormField,
  Input,
  Modal,
  MoneyInput,
  PendingButton,
  Select,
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

  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [transferTotal, setTransferTotal] = useState<number | null>(
    initialTransferCents,
  );
  const [date, setDate] = useState(maxDate);
  const [note, setNote] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const first = goals.find(
      (goal) =>
        !goal.archivedAt &&
        goal.currency === currency &&
        goal.status !== "completed",
    );
    const fallback = goals.find(
      (goal) => !goal.archivedAt && goal.currency === currency,
    );
    return first ? [first.id] : fallback ? [fallback.id] : [];
  });
  const [mode, setMode] = useState<"choose" | "form">("choose");
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollToNewGoal = useRef(false);
  const [scrollEdges, setScrollEdges] = useState({
    above: false,
    below: false,
  });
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
  const hasOtherCurrencyGoals = useMemo(
    () => goals.some((goal) => !goal.archivedAt && goal.currency !== currency),
    [currency, goals],
  );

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

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;

    if (scrollToNewGoal.current) {
      list.scrollTop = list.scrollHeight;
      scrollToNewGoal.current = false;
    }

    const updateEdges = () => {
      setScrollEdges({
        above: list.scrollTop > 1,
        below: list.scrollTop + list.clientHeight < list.scrollHeight - 1,
      });
    };
    updateEdges();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateEdges);
    observer?.observe(list);
    for (const child of list.children) observer?.observe(child);
    list.addEventListener("scroll", updateEdges, { passive: true });
    return () => {
      observer?.disconnect();
      list.removeEventListener("scroll", updateEdges);
    };
  }, [selectedIds, mode, hasMonthlyPlan, planQuery.isLoading]);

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
    setMode("form");
    setSelectedIds((current) =>
      Array.from(
        new Set([
          ...current.filter((id) => amounts[id] != null),
          ...planAllocatableItems.map((item) => item.goal_id),
        ]),
      ),
    );
    setAmounts((current) => {
      const next = { ...current };
      for (const item of planAllocatableItems) {
        if (next[item.goal_id] == null) {
          next[item.goal_id] = item.remaining_cents;
        }
      }
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (selectedIds.includes("")) {
      setError(t("goals.chooseDepositGoal"));
      return;
    }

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
      contentClassName="flex max-w-xl flex-col"
    >
      <form
        onSubmit={(event) => void submit(event)}
        noValidate
        className="flex min-h-0 flex-col gap-4"
      >
        <div className="space-y-1">
          <h2 id="add-savings-modal-title" className="text-lg font-semibold">
            {t(
              selectedIds.length > 1 && mode === "form"
                ? "goals.splitDepositsTitle"
                : "goals.splitDepositTitle",
            )}
          </h2>
        </div>

        {mode === "choose" && (planQuery.isLoading || hasMonthlyPlan) ? (
          <div className="space-y-3">
            {planQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">
                {t("goals.loadingDepositOptions")}
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  {t("goals.chooseDepositMethod")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start"
                  onClick={handleFillFromPlan}
                >
                  {hidePlanAmounts
                    ? t("goals.revealMonthlyPlanToFill")
                    : t("goals.fillFromMonthlyPlan")}
                </Button>
                {planNotice ? (
                  <p className="text-sm text-muted-foreground">{planNotice}</p>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => setMode("form")}
                >
                  {t("goals.enterDepositManually")}
                </Button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="relative flex min-h-0 shrink flex-col">
              <div
                ref={listRef}
                role="region"
                aria-label={t("goals.depositGoalsList")}
                tabIndex={0}
                className="min-h-0 max-h-[min(48dvh,24rem)] space-y-3 overflow-y-auto overscroll-contain rounded-lg pr-2 focus-visible:outline-2 focus-visible:outline-ring"
              >
                {selectedIds.map((id) => {
                  const goal = nonArchivedSameCurrency.find(
                    (item) => item.id === id,
                  );
                  if (!goal && id !== "") return null;
                  const amount = amounts[id] ?? null;
                  const exceedsTarget =
                    goal != null &&
                    goal.targetAmount !== null &&
                    amount !== null &&
                    goal.currentAmount * 100 + amount > goal.targetAmount * 100;
                  return (
                    <div
                      key={id}
                      className="rounded-lg border border-border p-3"
                    >
                      <div className="flex items-end gap-2">
                        <div className="min-w-0 flex-1">
                          <FormField label={t("goals.goalColumn")}>
                            <Select
                              value={id}
                              onChange={(event) => {
                                const nextId = event.target.value;
                                setSelectedIds((current) =>
                                  current.map((value) =>
                                    value === id ? nextId : value,
                                  ),
                                );
                                setAmounts((current) => {
                                  const next = {
                                    ...current,
                                    [nextId]: current[id] ?? null,
                                  };
                                  delete next[id];
                                  return next;
                                });
                              }}
                            >
                              <option value="" disabled>
                                {t("goals.chooseDepositGoal")}
                              </option>
                              {nonArchivedSameCurrency
                                .filter(
                                  (item) =>
                                    item.id === id ||
                                    !selectedIds.includes(item.id),
                                )
                                .map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.name}
                                  </option>
                                ))}
                            </Select>
                          </FormField>
                        </div>
                        <div className="w-36">
                          <FormField label={t("goals.depositAmountColumn")}>
                            <MoneyInput
                              currency={currency}
                              aria-label={
                                goal
                                  ? t("goals.depositAmountFor", {
                                      goalName: goal.name,
                                    })
                                  : t("goals.depositAmountColumn")
                              }
                              disabled={!goal}
                              minorUnits={amount}
                              onMinorUnitsChange={(value) =>
                                setAmounts((current) => ({
                                  ...current,
                                  [id]: value,
                                }))
                              }
                            />
                          </FormField>
                        </div>
                        {selectedIds.length > 1 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 text-muted-foreground"
                            onClick={() => {
                              setSelectedIds((current) =>
                                current.filter((value) => value !== id),
                              );
                              setAmounts((current) => {
                                const next = { ...current };
                                delete next[id];
                                return next;
                              });
                            }}
                            aria-label={t("goals.removeDepositGoal")}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                      {exceedsTarget ? (
                        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                          {t("goals.exceedsGoalTarget")}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {scrollEdges.above ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-card to-transparent"
                />
              ) : null}
              {scrollEdges.below ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-card to-transparent"
                />
              ) : null}
            </div>
            {selectedIds.length < nonArchivedSameCurrency.length ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                disabled={selectedIds.includes("")}
                onClick={() => {
                  scrollToNewGoal.current = true;
                  setSelectedIds((current) => [...current, ""]);
                }}
              >
                {t("goals.addDepositGoal")}
              </Button>
            ) : null}
            {hasOtherCurrencyGoals ? (
              <p className="text-xs text-muted-foreground">
                {t("goals.otherCurrencySplitNote")}
              </p>
            ) : null}
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                {t("goals.depositDetails")}
              </summary>
              <div className="mt-3 space-y-3">
                <FormField
                  label={t("goals.transferTotalOptional")}
                  hint={t("goals.transferTotalHint")}
                >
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
                <FormField label={t("goals.note")}>
                  <Textarea
                    rows={2}
                    maxLength={500}
                    value={note}
                    placeholder={t("goals.notePlaceholder")}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </FormField>
              </div>
            </details>

            {error ? <Alert variant="error">{error}</Alert> : null}

            <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-card pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                aria-atomic="true"
                aria-live="polite"
                className="space-y-0.5 text-sm"
              >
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
          </>
        )}
      </form>
    </Modal>
  );
}
