import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AsyncState,
  Button,
  Card,
  EmptyState,
  ProgressBar,
  SectionCard,
  SegmentedControl,
} from "@monqom/ui";
import { goalsApi } from "@/api/contract";
import { AddSavingsModal } from "@/components/goals/AddSavingsModal";
import { BalanceCheckModal } from "@/components/goals/BalanceCheckModal";
import { GoalStatusBadge } from "@/components/goals/GoalStatusBadge";
import { SavingsOverviewCard } from "@/components/goals/SavingsOverviewCard";
import { SensitiveSavingsAmount } from "@/components/goals/SensitiveSavingsAmount";
import { HelpLink } from "@/components/layout/HelpLink";
import { PageContainer, PageHeader } from "@/components/layout/PageLayout";
import { WorkspaceErrorState } from "@/components/WorkspaceErrorState";
import { useGoals, useSavingsBalanceCheck } from "@/hooks/useGoals";
import { useToast } from "@/hooks/useToast";
import { useWorkspace } from "@/hooks/useWorkspace";
import { formatLongDate } from "@/lib/date-only";
import { getApiErrorMessage } from "@/lib/api-errors";
import { todayInTimeZone } from "@/lib/goals";
import { formatCurrency } from "@/lib/money";
import { queryKeys } from "@/lib/query-client";
import type { Goal } from "@/types/goal";

type View = "active" | "completed" | "archived";

export default function GoalsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast(3000);
  const {
    workspaceId,
    workspace,
    isLoading: workspaceLoading,
    error: workspaceError,
    refetch: retryWorkspace,
  } = useWorkspace();
  const { goals, isLoading, error, retry } = useGoals(workspaceId ?? "", true);
  const { balanceCheck } = useSavingsBalanceCheck(workspaceId ?? "");

  const [view, setView] = useState<View>("active");
  const [balanceModalOpen, setBalanceModalOpen] = useState(false);
  const [addSavingsState, setAddSavingsState] = useState<{
    open: boolean;
    initialTransferCents: number | null;
  }>({ open: false, initialTransferCents: null });
  const [actionError, setActionError] = useState<string | null>(null);

  const visible = goals.filter((goal) => {
    if (view === "archived") return Boolean(goal.archivedAt);
    if (goal.archivedAt) return false;
    if (view === "completed") return goal.status === "completed";
    return goal.status !== "completed";
  });

  const tabCounts: Record<View, number> = {
    active: goals.filter(
      (goal) => !goal.archivedAt && goal.status !== "completed",
    ).length,
    completed: goals.filter(
      (goal) => !goal.archivedAt && goal.status === "completed",
    ).length,
    archived: goals.filter((goal) => Boolean(goal.archivedAt)).length,
  };

  const baseCurrency =
    workspace?.baseCurrency ?? balanceCheck?.currency ?? "USD";
  const timeZone = workspace?.timezone ?? "UTC";
  const today = todayInTimeZone(timeZone);
  const hasDepositableGoals = goals.some(
    (goal) => !goal.archivedAt && goal.currency === baseCurrency,
  );

  async function handleClearBalanceCheck() {
    if (!workspaceId) return;
    setActionError(null);
    try {
      await goalsApi.goalsControllerClearBalanceCheck(workspaceId);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.goals(workspaceId),
      });
      showToast(t("goals.balanceCheckCleared"));
    } catch (nextError) {
      setActionError(
        getApiErrorMessage(nextError) || t("goals.balanceCheckSaveError"),
      );
    }
  }

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        title={t("goals.title")}
        description={
          <>
            {t("goals.description")}{" "}
            <HelpLink
              newTab
              article="goals"
              className="underline underline-offset-4 hover:text-foreground"
            >
              {t("help.goalGuide")}
            </HelpLink>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hasDepositableGoals ? (
              <Button
                type="button"
                variant="outline"
                disabled={!workspaceId}
                onClick={() =>
                  setAddSavingsState({ open: true, initialTransferCents: null })
                }
              >
                {t("goals.addOperationButton")}
              </Button>
            ) : null}
            <Button
              type="button"
              disabled={!workspaceId}
              onClick={() => navigate("/goals/new")}
            >
              {t("goals.add")}
            </Button>
          </div>
        }
      />

      {actionError ? <Alert variant="error">{actionError}</Alert> : null}

      {!workspaceLoading &&
      !workspaceError &&
      workspaceId &&
      !isLoading &&
      !error &&
      balanceCheck &&
      (goals.length > 0 || balanceCheck.state !== "unset") ? (
        <SavingsOverviewCard
          goals={goals}
          balanceCheck={balanceCheck}
          activeView={view}
          locale={i18n.language}
          onShowCompleted={() => setView("completed")}
          onOpenBalanceCheck={() => setBalanceModalOpen(true)}
          onClearBalanceCheck={() => void handleClearBalanceCheck()}
          onAssignUnassigned={(amountMinorUnits) =>
            setAddSavingsState({
              open: true,
              initialTransferCents: amountMinorUnits,
            })
          }
        />
      ) : null}

      <SegmentedControl
        value={view}
        ariaLabel={t("goals.title")}
        options={(["active", "completed", "archived"] as const).map((item) => ({
          value: item,
          label: t("goals.tabWithCount", {
            label: t(item === "active" ? "goals.allActive" : `goals.${item}`),
            count: tabCounts[item],
          }),
        }))}
        onChange={setView}
      />

      {workspaceLoading ? (
        <SectionCard>
          <AsyncState
            status="loading"
            message={t("common.loading")}
            skeletonRows={4}
          />
        </SectionCard>
      ) : workspaceError || !workspaceId ? (
        <SectionCard>
          <WorkspaceErrorState
            message={workspaceError ?? t("common.noWorkspace")}
            onRetry={workspaceError ? () => void retryWorkspace() : undefined}
          />
        </SectionCard>
      ) : isLoading ? (
        <SectionCard>
          <AsyncState
            status="loading"
            message={t("common.loading")}
            skeletonRows={4}
          />
        </SectionCard>
      ) : error ? (
        <SectionCard>
          <AsyncState
            status="error"
            message={error}
            onRetry={() => void retry()}
          />
        </SectionCard>
      ) : goals.length === 0 ? (
        <SectionCard>
          <EmptyState
            title={t("goals.empty")}
            description={t("goals.emptyDescription")}
            actionLabel={t("goals.add")}
            onAction={() => navigate("/goals/new")}
          />
        </SectionCard>
      ) : visible.length === 0 ? (
        <SectionCard>
          <p className="py-10 text-center text-sm text-muted-foreground">
            {t("goals.noResults")}
          </p>
        </SectionCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visible.map((goal) => (
            <GoalCard key={goal.id} goal={goal} locale={i18n.language} />
          ))}
        </div>
      )}

      {balanceModalOpen && workspaceId && balanceCheck ? (
        <BalanceCheckModal
          open
          workspaceId={workspaceId}
          balanceCheck={balanceCheck}
          onClose={() => setBalanceModalOpen(false)}
          onSaved={async (message) => {
            setBalanceModalOpen(false);
            showToast(message);
          }}
        />
      ) : null}

      {addSavingsState.open && workspaceId ? (
        <AddSavingsModal
          open
          workspaceId={workspaceId}
          currency={baseCurrency}
          timeZone={timeZone}
          maxDate={today}
          goals={goals}
          initialTransferCents={addSavingsState.initialTransferCents}
          onClose={() =>
            setAddSavingsState({ open: false, initialTransferCents: null })
          }
          onSaved={async (message) => {
            setAddSavingsState({ open: false, initialTransferCents: null });
            showToast(message);
          }}
        />
      ) : null}
    </PageContainer>
  );
}

function GoalCard({ goal, locale }: { goal: Goal; locale: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/goals/${goal.id}`}
      className="rounded-xl focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card
        padding="responsive"
        className="h-full space-y-5 transition-colors hover:border-primary/50 hover:bg-muted/20"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate font-semibold">{goal.name}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {goal.targetDate
                ? t("goals.due", {
                    date: formatLongDate(goal.targetDate, locale),
                  })
                : goal.targetAmount !== null
                  ? t("goals.noDeadline")
                  : t("goals.openFundLabel")}
            </p>
          </div>
          {goal.status !== "active" ? (
            <GoalStatusBadge status={goal.status} size="sm" />
          ) : null}
        </div>
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <SensitiveSavingsAmount
              revealId={`goal-card-current-${goal.id}`}
              value={formatCurrency(goal.currentAmount, goal.currency)}
              className="font-semibold tabular-nums"
            />
            {goal.progressPercentage !== null ? (
              <span className="text-xs tabular-nums text-muted-foreground">
                {goal.progressPercentage}%
              </span>
            ) : null}
          </div>
          {goal.targetAmount !== null ? (
            <>
              <ProgressBar
                value={goal.progressPercentage ?? 0}
                ariaLabel={t("goals.progressLabel", {
                  name: goal.name,
                  percent: goal.progressPercentage ?? 0,
                })}
              />
              <p className="mt-2 flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
                <span>{t("goals.targetLabel")}</span>
                <SensitiveSavingsAmount
                  revealId={`goal-card-target-${goal.id}`}
                  value={formatCurrency(goal.targetAmount, goal.currency)}
                  className="tabular-nums"
                />
              </p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("goals.openFundDescription")}
            </p>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-4">
          {goal.archivedAt ? (
            <span className="text-xs text-muted-foreground">
              {t("goals.archivedLabel")}
            </span>
          ) : goal.status === "completed" ? (
            <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
              {t("goals.completedMessage")}
            </span>
          ) : goal.status === "overdue" ? (
            <span className="text-sm text-muted-foreground">
              {t("goals.deadlinePassed")}
            </span>
          ) : goal.targetAmount === null ? (
            <span className="text-xs text-muted-foreground">
              {t("goals.openFundNoCeiling")}
            </span>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">
                {t("goals.remaining")}
              </span>
              <SensitiveSavingsAmount
                revealId={`goal-card-remaining-${goal.id}`}
                value={formatCurrency(goal.remainingAmount ?? 0, goal.currency)}
                className="font-semibold tabular-nums"
              />
            </>
          )}
        </div>
      </Card>
    </Link>
  );
}
