import { useTranslation } from "react-i18next";
import { useOptionalAuth } from "@/contexts/AuthContext";
import { useSalaryPrivacy } from "@/contexts/SalaryPrivacyContext";
import { cn } from "@/lib/utils";

interface SensitiveSavingsAmountProps {
  revealId: string;
  value: string;
  ariaLabel?: string;
  className?: string;
}

export function SensitiveSavingsAmount({
  revealId,
  value,
  ariaLabel,
  className,
}: SensitiveSavingsAmountProps) {
  const { t } = useTranslation();
  const user = useOptionalAuth()?.user;
  const { isRevealed, reveal } = useSalaryPrivacy();
  const shouldMask = Boolean(user?.hideSalaryAmounts);
  const revealed = isRevealed(revealId);

  if (!shouldMask || revealed) {
    return (
      <span
        className={className}
        data-sensitive-amount={shouldMask ? "revealed" : "visible"}
      >
        {value}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={cn(
        "inline-flex cursor-pointer select-none border-0 bg-transparent p-0 font-inherit blur-[8px] transition-[filter] duration-200 hover:blur-[5px] focus-visible:blur-[5px]",
        className,
      )}
      data-sensitive-amount="masked"
      aria-label={ariaLabel ?? t("goals.revealSavingsAmount")}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        reveal(revealId);
      }}
    >
      {value}
    </button>
  );
}
