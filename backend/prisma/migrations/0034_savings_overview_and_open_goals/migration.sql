CREATE TABLE "savings_balance_snapshots" (
    "workspace_id" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "pool_total_at_check" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "savings_balance_snapshots_pkey" PRIMARY KEY ("workspace_id"),
    CONSTRAINT "savings_balance_snapshots_amount_nonnegative" CHECK ("amount" >= 0),
    CONSTRAINT "savings_balance_snapshots_pool_total_nonnegative" CHECK ("pool_total_at_check" >= 0),
    CONSTRAINT "savings_balance_snapshots_workspace_id_fkey"
        FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "goals"
    ALTER COLUMN "target_amount" DROP NOT NULL,
    ALTER COLUMN "target_date" DROP NOT NULL,
    ALTER COLUMN "plan_start_month" DROP NOT NULL;

ALTER TABLE "goals" DROP CONSTRAINT IF EXISTS "goals_target_amount_positive";
ALTER TABLE "goals"
    ADD CONSTRAINT "goals_target_amount_positive"
        CHECK ("target_amount" IS NULL OR "target_amount" > 0),
    ADD CONSTRAINT "goals_plan_start_month_consistency"
        CHECK (("plan_start_month" IS NOT NULL) = ("target_amount" IS NOT NULL AND "target_date" IS NOT NULL));
