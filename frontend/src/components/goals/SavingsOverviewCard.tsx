import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, CheckCircle2, Info, Scale } from "lucide-react";
import { Button, SectionCard } from "@monqom/ui";
import { useOptionalAuth } from "@/contexts/AuthContext";
import { useSalaryPrivacy } from "@/contexts/SalaryPrivacyContext";
import { formatLongDate } from "@/lib/date-only";
import { buildSavingsBreakdown } from "@/lib/goals";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import type {
  Goal,
  SavingsBalanceCheck,
  SavingsBreakdownSegment,
} from "@/types/goal";
import { SensitiveSavingsAmount } from "./SensitiveSavingsAmount";

interface SavingsOverviewCardProps {
  goals: Goal[];
  balanceCheck: SavingsBalanceCheck;
  activeView: "active" | "completed" | "archived";
  locale: string;
  onShowCompleted: () => void;
  onOpenBalanceCheck: () => void;
  onClearBalanceCheck: () => void;
  onAssignUnassigned: (amountMinorUnits: number) => void;
}

export function SavingsOverviewCard({
  goals,
  balanceCheck,
  activeView,
  locale,
  onShowCompleted,
  onOpenBalanceCheck,
  onClearBalanceCheck,
  onAssignUnassigned,
}: SavingsOverviewCardProps) {
  const { t } = useTranslation();
  const user = useOptionalAuth()?.user;
  const { isRevealed, revealAll } = useSalaryPrivacy();
  const [activeSegment, setActiveSegment] = useState<string | null>(null);
  const breakdown = buildSavingsBreakdown(goals, balanceCheck);
  const diffMasked = Boolean(
    user?.hideSalaryAmounts &&
    !revealAll &&
    !isRevealed("goals-overview-balance-diff"),
  );
  const unassignedCents =
    balanceCheck.difference !== null && balanceCheck.difference > 0
      ? Math.round(balanceCheck.difference * 100)
      : 0;

  function segmentLabel(segment: SavingsBreakdownSegment): string {
    if (segment.kind === "goal") return segment.name ?? "";
    if (segment.kind === "other") {
      return t("goals.otherGoals", { count: segment.otherCount ?? 0 });
    }
    return t("goals.notAssigned");
  }

  return (
    <SectionCard padding="responsive" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {t("goals.totalSaved")}
          </p>
          <p className="mt-1">
            <SensitiveSavingsAmount
              revealId="goals-overview-total"
              value={formatCurrency(
                balanceCheck.poolTotal,
                balanceCheck.currency,
              )}
              className="text-3xl font-semibold tracking-tight tabular-nums"
            />
          </p>
          {activeView === "active" && balanceCheck.completedCount > 0 ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <button
                type="button"
                className="underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={onShowCompleted}
              >
                {t("goals.completedIncluded", {
                  count: balanceCheck.completedCount,
                })}
              </button>
              <span aria-hidden="true">-</span>
              <SensitiveSavingsAmount
                revealId="goals-overview-completed"
                value={formatCurrency(
                  balanceCheck.completedTotal,
                  balanceCheck.currency,
                )}
                className="tabular-nums"
              />
            </div>
          ) : null}
        </div>
        {balanceCheck.state === "unset" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenBalanceCheck}
          >
            <Scale aria-hidden="true" />
            {t("goals.compareBalance")}
          </Button>
        ) : null}
      </div>

      {balanceCheck.state !== "unset" ? (
        <div
          className={cn(
            "flex flex-col gap-3 rounded-lg border px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between",
            balanceCheck.state === "over_allocated"
              ? "border-amber-500/40 bg-amber-500/10"
              : balanceCheck.state === "matched"
                ? "border-emerald-500/30 bg-emerald-500/10"
                : "border-border bg-muted/40",
          )}
        >
          <div className="min-w-0 space-y-1 text-sm">
            {balanceCheck.state === "unassigned" ? (
              <>
                <div className="flex flex-wrap items-baseline gap-1.5 font-medium">
                  <span>{t("goals.unassignedSummary")}</span>
                  <SensitiveSavingsAmount
                    revealId="goals-overview-balance-diff"
                    value={formatCurrency(
                      balanceCheck.difference ?? 0,
                      balanceCheck.currency,
                    )}
                    className="font-semibold tabular-nums"
                  />
                </div>
                {balanceCheck.actualBalance !== null ? (
                  <p className="flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
                    <span>
                      {t("goals.actualBalanceInline", { amount: "" }).trim()}
                    </span>
                    <SensitiveSavingsAmount
                      revealId="goals-overview-actual"
                      value={formatCurrency(
                        balanceCheck.actualBalance,
                        balanceCheck.currency,
                      )}
                      className="tabular-nums"
                    />
                  </p>
                ) : null}
              </>
            ) : balanceCheck.state === "matched" ? (
              <div className="flex flex-wrap items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>{t("goals.balanceMatched")}</span>
                {balanceCheck.actualBalance !== null ? (
                  <SensitiveSavingsAmount
                    revealId="goals-overview-actual"
                    value={formatCurrency(
                      balanceCheck.actualBalance,
                      balanceCheck.currency,
                    )}
                    className="tabular-nums text-foreground"
                  />
                ) : null}
              </div>
            ) : balanceCheck.state === "over_allocated" ? (
              <>
                <div className="flex flex-wrap items-baseline gap-1.5 font-medium text-amber-800 dark:text-amber-200">
                  <AlertCircle
                    size={16}
                    className="shrink-0 self-center"
                    aria-hidden="true"
                  />
                  <span>{t("goals.overAllocatedSummary")}</span>
                  <SensitiveSavingsAmount
                    revealId="goals-overview-balance-diff"
                    value={formatCurrency(
                      Math.abs(balanceCheck.difference ?? 0),
                      balanceCheck.currency,
                    )}
                    className="font-semibold tabular-nums"
                  />
                </div>
                {balanceCheck.actualBalance !== null ? (
                  <p className="flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
                    <span>
                      {t("goals.actualBalanceInline", { amount: "" }).trim()}
                    </span>
                    <SensitiveSavingsAmount
                      revealId="goals-overview-actual"
                      value={formatCurrency(
                        balanceCheck.actualBalance,
                        balanceCheck.currency,
                      )}
                      className="tabular-nums"
                    />
                  </p>
                ) : null}
              </>
            ) : (
              <div className="flex items-start gap-2 text-muted-foreground">
                <Info
                  size={16}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {t("goals.balanceStale", {
                    date: balanceCheck.checkedAt
                      ? formatLongDate(
                          balanceCheck.checkedAt.slice(0, 10),
                          locale,
                        )
                      : "",
                  })}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {balanceCheck.state === "unassigned" && unassignedCents > 0 ? (
              <Button
                type="button"
                size="sm"
                onClick={() => onAssignUnassigned(unassignedCents)}
              >
                {diffMasked
                  ? t("goals.assignUnassignedMasked")
                  : t("goals.assignUnassigned", {
                      amount: formatCurrency(
                        balanceCheck.difference ?? 0,
                        balanceCheck.currency,
                      ),
                    })}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenBalanceCheck}
            >
              {t("goals.updateBalanceCheck")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearBalanceCheck}
            >
              {t("goals.clearBalanceCheck")}
            </Button>
          </div>
        </div>
      ) : null}

      {breakdown.showBar ? (
        <div className="space-y-3 pt-1">
          <div
            role="img"
            aria-label={t("goals.breakdownLabel")}
            className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
            onMouseLeave={() => setActiveSegment(null)}
          >
            {breakdown.segments.map((segment) => (
              <div
                key={segment.key}
                data-segment={segment.key}
                className={cn(
                  "h-full transition-opacity",
                  activeSegment && activeSegment !== segment.key
                    ? "opacity-35"
                    : "opacity-100",
                )}
                style={{
                  width: `${segment.percentage}%`,
                  backgroundColor: segment.color,
                }}
                onMouseEnter={() => setActiveSegment(segment.key)}
              />
            ))}
          </div>
          <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {breakdown.segments.map((segment) => {
              const label = segmentLabel(segment);
              return (
                <li key={segment.key}>
                  <div
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
                      activeSegment === segment.key
                        ? "bg-muted/80"
                        : "hover:bg-muted/50",
                    )}
                    onMouseEnter={() => setActiveSegment(segment.key)}
                    onMouseLeave={() => setActiveSegment(null)}
                  >
                    <button
                      type="button"
                      aria-pressed={activeSegment === segment.key}
                      onFocus={() => setActiveSegment(segment.key)}
                      onBlur={() => setActiveSegment(null)}
                      onClick={() =>
                        setActiveSegment((current) =>
                          current === segment.key ? null : segment.key,
                        )
                      }
                      className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: segment.color }}
                      />
                      <span className="truncate font-medium">{label}</span>
                    </button>
                    <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums text-muted-foreground">
                      <SensitiveSavingsAmount
                        revealId={`goals-legend-${segment.key}`}
                        value={formatCurrency(
                          segment.amount,
                          breakdown.currency,
                        )}
                        className="font-medium text-foreground"
                      />
                      <span>{Math.round(segment.percentage)}%</span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {balanceCheck.excludedOtherCurrencyCount > 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("goals.excludedCurrencies", {
            count: balanceCheck.excludedOtherCurrencyCount,
            currency: balanceCheck.currency,
          })}
        </p>
      ) : null}
    </SectionCard>
  );
}
