import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, CalendarDays, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AsyncState,
  Button,
  Card,
  FormField,
  Input,
  MoneyInput,
  PendingButton,
  SectionCard,
} from "@monqom/ui";
import { goalsApi } from "@/api/contract";
import type { CreateGoalDto, UpdateGoalDto } from "@/api/client";
import { getApiErrorMessage } from "@/lib/api-errors";
import {
  addMonthsClamped,
  mapGoal,
  previewMonthlyAmount,
  todayInTimeZone,
} from "@/lib/goals";
import { formatLongDate } from "@/lib/date-only";
import { formatCurrency } from "@/lib/money";
import { queryKeys } from "@/lib/query-client";
import { useGoal } from "@/hooks/useGoals";
import { useToast } from "@/hooks/useToast";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageContainer, PageHeader } from "@/components/layout/PageLayout";
import { WorkspaceErrorState } from "@/components/WorkspaceErrorState";
import type { ApiGoal } from "@/types/api-contracts";

export default function GoalFormPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { goalId = "" } = useParams();
  const editing = Boolean(goalId);
  const {
    workspaceId,
    workspace,
    isLoading: workspaceLoading,
    error: workspaceError,
    refetch: retryWorkspace,
  } = useWorkspace();
  const queryClient = useQueryClient();
  const detail = useGoal(workspaceId ?? "", goalId);
  const { showToast } = useToast(3000);
  const today = todayInTimeZone(workspace?.timezone ?? "UTC");
  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState<number | null>(null);
  const [initialAmount, setInitialAmount] = useState<number | null>(0);
  const [targetDate, setTargetDate] = useState("");
  const [includeCurrentMonth, setIncludeCurrentMonth] = useState(false);
  const [loadedGoalId, setLoadedGoalId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!detail.goal || loadedGoalId === detail.goal.id) return;
    // Hydrate the controlled edit form once after its async query resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(detail.goal.name);
    setTargetAmount(
      detail.goal.targetAmount !== null
        ? Math.round(detail.goal.targetAmount * 100)
        : null,
    );
    setInitialAmount(Math.round(detail.goal.initialAmount * 100));
    setTargetDate(detail.goal.targetDate ?? "");
    setLoadedGoalId(detail.goal.id);
  }, [detail.goal, loadedGoalId]);

  const minDate = addMonthsClamped(today, 1);
  const maxDate = addMonthsClamped(today, 120);
  const savedCents =
    editing && detail.goal
      ? Math.round(
          (detail.goal.currentAmount - detail.goal.initialAmount) * 100,
        ) + (initialAmount ?? 0)
      : (initialAmount ?? 0);
  const hasTargetAmount = targetAmount !== null && targetAmount > 0;
  const hasScheduleInputs = hasTargetAmount && Boolean(targetDate);
  const showScheduleToggle =
    hasScheduleInputs && (!editing || detail.goal?.planStartMonth === null);

  const preview = useMemo(() => {
    if (!targetDate || targetAmount === null || targetAmount <= 0) return null;
    const startMonth =
      editing && detail.goal ? detail.goal.planStartMonth : null;
    const includeMonth = startMonth
      ? startMonth <= today.slice(0, 7)
      : includeCurrentMonth;
    return previewMonthlyAmount({
      targetAmountCents: targetAmount,
      initialAmountCents: savedCents,
      today,
      targetDate,
      includeCurrentMonth: includeMonth,
    });
  }, [
    detail.goal,
    editing,
    includeCurrentMonth,
    savedCents,
    targetAmount,
    targetDate,
    today,
  ]);
  const currency = workspace?.baseCurrency ?? "USD";

  async function submit(event: FormEvent) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = t("goals.invalidName");
    if (targetAmount !== null && targetAmount <= 0) {
      nextErrors.target = t("goals.invalidTarget");
    }
    if (targetDate) {
      if (targetAmount === null || targetAmount <= 0) {
        nextErrors.target = t("goals.targetAmountRequiredForDate");
      }
      if (
        targetDate !== detail.goal?.targetDate &&
        (targetDate < minDate || targetDate > maxDate)
      ) {
        nextErrors.date = t("goals.invalidDate");
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length || !workspaceId) return;

    setSaving(true);
    setSubmitError(null);
    try {
      let response;
      if (editing && detail.goal) {
        const body: UpdateGoalDto = {};
        if (name.trim() !== detail.goal.name) body.name = name.trim();
        const nextTargetMajor =
          targetAmount !== null ? targetAmount / 100 : null;
        if (nextTargetMajor !== detail.goal.targetAmount) {
          body.target_amount = nextTargetMajor;
        }
        const nextInitialMajor = (initialAmount ?? 0) / 100;
        if (nextInitialMajor !== detail.goal.initialAmount) {
          body.initial_amount = nextInitialMajor;
        }
        const nextTargetDate = targetDate || null;
        if (nextTargetDate !== detail.goal.targetDate) {
          body.target_date = nextTargetDate;
        }
        if (
          showScheduleToggle &&
          detail.goal.planStartMonth === null &&
          Object.keys(body).length > 0
        ) {
          body.include_current_month = includeCurrentMonth;
        }
        if (Object.keys(body).length === 0) {
          navigate(`/goals/${goalId}`);
          return;
        }
        response = await goalsApi.goalsControllerUpdate(
          goalId,
          workspaceId,
          body,
        );
      } else {
        const createBody: CreateGoalDto = {
          name: name.trim(),
          initial_amount: (initialAmount ?? 0) / 100,
          ...(targetAmount !== null
            ? { target_amount: targetAmount / 100 }
            : {}),
          ...(targetDate ? { target_date: targetDate } : {}),
          ...(hasScheduleInputs
            ? { include_current_month: includeCurrentMonth }
            : {}),
        };
        response = await goalsApi.goalsControllerCreate(
          workspaceId,
          createBody,
        );
      }
      const saved = mapGoal(response.data as ApiGoal);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.goals(workspaceId),
      });
      queryClient.setQueryData(queryKeys.goal(workspaceId, saved.id), saved);
      showToast(t(editing ? "goals.updated" : "goals.created"));
      navigate(`/goals/${saved.id}`);
    } catch (error) {
      setSubmitError(getApiErrorMessage(error) || t("goals.saveError"));
    } finally {
      setSaving(false);
    }
  }

  if (workspaceLoading) {
    return (
      <PageContainer>
        <AsyncState
          status="loading"
          message={t("common.loading")}
          skeletonRows={5}
        />
      </PageContainer>
    );
  }
  if (workspaceError || !workspaceId || !workspace) {
    return (
      <PageContainer>
        <WorkspaceErrorState
          message={workspaceError ?? t("common.noWorkspace")}
          onRetry={workspaceError ? () => void retryWorkspace() : undefined}
        />
      </PageContainer>
    );
  }
  if (editing && detail.isLoading) {
    return (
      <PageContainer>
        <AsyncState
          status="loading"
          message={t("common.loading")}
          skeletonRows={5}
        />
      </PageContainer>
    );
  }
  if (editing && detail.error) {
    return (
      <PageContainer>
        <AsyncState
          status="error"
          message={detail.error}
          onRetry={() => void detail.retry()}
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        beforeTitle={
          <Link
            to={editing ? `/goals/${goalId}` : "/goals"}
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={16} aria-hidden="true" /> {t("goals.back")}
          </Link>
        }
        title={t(editing ? "goals.editTitle" : "goals.createTitle")}
        description={t("goals.formDescription")}
      />

      <form
        onSubmit={(event) => void submit(event)}
        noValidate
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
      >
        <SectionCard className="space-y-5">
          <FormField label={t("goals.name")} error={errors.name} required>
            <Input
              value={name}
              maxLength={80}
              placeholder={t("goals.namePlaceholder")}
              onChange={(event) => setName(event.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t("goals.targetAmount")}
              hint={t("goals.optionalHint")}
              error={errors.target}
            >
              <MoneyInput
                currency={currency}
                minorUnits={targetAmount}
                onMinorUnitsChange={setTargetAmount}
              />
            </FormField>
            <FormField label={t("goals.initialAmount")}>
              <MoneyInput
                currency={currency}
                minorUnits={initialAmount}
                onMinorUnitsChange={setInitialAmount}
              />
            </FormField>
          </div>
          <div className="space-y-1.5">
            <FormField
              label={t("goals.targetDate")}
              hint={t("goals.optionalHint")}
              error={errors.date}
            >
              <Input
                type="date"
                min={
                  editing &&
                  targetDate === detail.goal?.targetDate &&
                  targetDate < minDate
                    ? targetDate
                    : minDate
                }
                max={maxDate}
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
              />
            </FormField>
            {targetDate ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setTargetDate("")}
              >
                {t("goals.clearField")}
              </Button>
            ) : null}
          </div>
          {showScheduleToggle ? (
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
              <input
                type="checkbox"
                checked={includeCurrentMonth}
                className="mt-1 size-4 accent-primary"
                onChange={(event) =>
                  setIncludeCurrentMonth(event.target.checked)
                }
              />
              <span>
                <span className="block text-sm font-medium">
                  {t("goals.includeCurrent")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("goals.includeCurrentHint")}
                </span>
              </span>
            </label>
          ) : null}
          {submitError ? <Alert variant="error">{submitError}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(editing ? `/goals/${goalId}` : "/goals")}
            >
              {t("common.cancel")}
            </Button>
            <PendingButton
              type="submit"
              isPending={saving}
              pendingLabel={t("goals.saving")}
            >
              {t(editing ? "goals.save" : "goals.create")}
            </PendingButton>
          </div>
        </SectionCard>

        <Card
          padding="responsive"
          className="h-fit space-y-5 border-primary/25 bg-primary/5 lg:sticky lg:top-6"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="text-primary" size={18} aria-hidden="true" />
            <h2 className="font-semibold">{t("goals.livePlan")}</h2>
          </div>
          {hasScheduleInputs ? (
            <>
              <PlanValue
                label={t("goals.monthlyNeeded")}
                value={
                  preview && targetDate >= today && preview.months > 0
                    ? formatCurrency(preview.monthlyAmountCents / 100, currency)
                    : t("goals.noMonthlyEstimate")
                }
                prominent
              />
              <PlanValue
                label={t("goals.remaining")}
                value={formatCurrency(
                  Math.max((targetAmount ?? 0) - savedCents, 0) / 100,
                  currency,
                )}
              />
              <PlanValue
                label={t("goals.plannedMonths")}
                value={String(preview?.months ?? 0)}
              />
              <div className="flex items-center gap-2 border-t border-border pt-4 text-sm text-muted-foreground">
                <CalendarDays size={16} aria-hidden="true" />
                {formatLongDate(targetDate, i18n.language)}
              </div>
            </>
          ) : hasTargetAmount ? (
            <>
              <PlanValue
                label={t("goals.monthlyNeeded")}
                value={t("goals.noMonthlyEstimate")}
                prominent
              />
              <PlanValue
                label={t("goals.remaining")}
                value={formatCurrency(
                  Math.max((targetAmount ?? 0) - savedCents, 0) / 100,
                  currency,
                )}
              />
              <p className="border-t border-border pt-4 text-xs text-muted-foreground">
                {t("goals.targetOnlyHint")}
              </p>
            </>
          ) : (
            <>
              <PlanValue
                label={t("goals.currentBalance")}
                value={formatCurrency(savedCents / 100, currency)}
                prominent
              />
              <PlanValue
                label={t("goals.targetSummary")}
                value={t("goals.openFundNoCeiling")}
              />
              <p className="border-t border-border pt-4 text-xs text-muted-foreground">
                {t("goals.openFundLivePlanHint")}
              </p>
            </>
          )}
        </Card>
      </form>
    </PageContainer>
  );
}

function PlanValue({
  label,
  value,
  prominent = false,
}: {
  label: string;
  value: string;
  prominent?: boolean;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={
          prominent
            ? "text-2xl font-semibold tabular-nums"
            : "font-medium tabular-nums"
        }
      >
        {value}
      </p>
    </div>
  );
}
