import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  FormField,
  Modal,
  MoneyInput,
  PendingButton,
} from "@monqom/ui";
import { goalsApi } from "@/api/contract";
import { getApiErrorMessage } from "@/lib/api-errors";
import { formatCurrency } from "@/lib/money";
import { queryKeys } from "@/lib/query-client";
import type { SavingsBalanceCheck } from "@/types/goal";
import { SensitiveSavingsAmount } from "./SensitiveSavingsAmount";

interface BalanceCheckModalProps {
  open: boolean;
  workspaceId: string;
  balanceCheck: SavingsBalanceCheck;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

export function BalanceCheckModal({
  open,
  workspaceId,
  balanceCheck,
  onClose,
  onSaved,
}: BalanceCheckModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState<number | null>(() =>
    balanceCheck.actualBalance !== null
      ? Math.round(balanceCheck.actualBalance * 100)
      : Math.round(balanceCheck.poolTotal * 100),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (amount === null || amount < 0) {
      setError(t("goals.invalidBalanceAmount"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      await goalsApi.goalsControllerUpdateBalanceCheck(workspaceId, {
        amount: amount / 100,
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.goals(workspaceId),
      });
      await onSaved(t("goals.balanceCheckSaved"));
    } catch (nextError) {
      setError(
        getApiErrorMessage(nextError) || t("goals.balanceCheckSaveError"),
      );
    } finally {
      setPending(false);
    }
  }

  async function handleClear() {
    setPending(true);
    setError(null);
    try {
      await goalsApi.goalsControllerClearBalanceCheck(workspaceId);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.goals(workspaceId),
      });
      await onSaved(t("goals.balanceCheckCleared"));
    } catch (nextError) {
      setError(
        getApiErrorMessage(nextError) || t("goals.balanceCheckSaveError"),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      preventClose={pending}
      ariaLabelledBy="balance-check-modal-title"
      contentClassName="max-w-md"
    >
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="space-y-1.5">
          <h2 id="balance-check-modal-title" className="text-lg font-semibold">
            {t("goals.balanceCheckTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("goals.balanceCheckHint")}
          </p>
          <p className="flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
            <span>{t("goals.currentMonqomTotal", { amount: "" }).trim()}</span>
            <SensitiveSavingsAmount
              revealId="balance-check-modal-pool"
              value={formatCurrency(
                balanceCheck.poolTotal,
                balanceCheck.currency,
              )}
              className="font-medium tabular-nums text-foreground"
            />
          </p>
        </div>

        <FormField label={t("goals.actualBalanceLabel")} required>
          <MoneyInput
            currency={balanceCheck.currency}
            minorUnits={amount}
            onMinorUnitsChange={setAmount}
          />
        </FormField>

        {error ? <Alert variant="error">{error}</Alert> : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {balanceCheck.state !== "unset" ? (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => void handleClear()}
            >
              {t("goals.clearBalanceCheck")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onClose}
            >
              {t("common.cancel")}
            </Button>
            <PendingButton
              type="submit"
              isPending={pending}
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
