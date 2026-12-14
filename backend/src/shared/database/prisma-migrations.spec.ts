import { readFileSync } from "fs";
import { join } from "path";

describe("Prisma migrations", () => {
  it("hardens integration credentials and atomically revokes on creator authority loss", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0023_integration_auth_hardening",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain('"creator_reference"');
    expect(migrationSql).toContain(
      '"integration_credentials_max_lifetime_check"',
    );
    expect(migrationSql).toContain('"integration_credentials_scopes_check"');
    expect(migrationSql).toContain('CREATE TABLE "integration_rate_limits"');
    expect(migrationSql).toContain(
      'CREATE TRIGGER "integration_membership_authority_changed"',
    );
    expect(migrationSql).toContain(
      'CREATE TRIGGER "integration_creator_account_deleted"',
    );
    expect(migrationSql).toContain("RETURNING c.*");
    expect(migrationSql).not.toContain("RETURNING c.*, i.");
  });

  it("enforces positive monetary amounts and valid budget months", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0001_init",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain("transactions_amount_positive_check");
    expect(migrationSql).toContain('CHECK ("amount" > 0)');
    expect(migrationSql).toContain("budgets_amount_positive_check");
    expect(migrationSql).toContain("budgets_month_valid_check");
    expect(migrationSql).toContain('CHECK ("month" BETWEEN 1 AND 12)');
  });

  it("adds registration fields and email verification token storage", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0002_auth_registration",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain('ADD COLUMN "name" TEXT NOT NULL');
    expect(migrationSql).toContain(
      'ADD COLUMN "email_verified" BOOLEAN NOT NULL DEFAULT false',
    );
    expect(migrationSql).toContain('CREATE TABLE "email_verification_tokens"');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "email_verification_tokens_token_key"',
    );
  });

  it("adds password reset token storage and session versioning", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0003_password_reset",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain(
      'ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0',
    );
    expect(migrationSql).toContain('CREATE TABLE "password_reset_tokens"');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "password_reset_tokens_token_key"',
    );
  });

  it("adds personal workspace type and timezone defaults", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0004_personal_workspace_on_registration",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain(
      "ADD COLUMN \"type\" TEXT NOT NULL DEFAULT 'personal'",
    );
    expect(migrationSql).toContain(
      "ADD COLUMN \"timezone\" TEXT NOT NULL DEFAULT 'UTC'",
    );
  });

  it("normalizes workspace membership roles to lowercase defaults", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0005_normalize_workspace_membership_roles",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain(
      "ALTER COLUMN \"role\" SET DEFAULT 'member'",
    );
    expect(migrationSql).toContain('SET "role" = LOWER("role")');
  });

  it("adds an expense transaction type default for new transactions", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0006_transaction_type",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain('ALTER TABLE "transactions"');
    expect(migrationSql).toContain(
      "ADD COLUMN \"type\" TEXT NOT NULL DEFAULT 'expense'",
    );
  });

  it("adds a case-insensitive transaction tag uniqueness index using LOWER()", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0007_transaction_tags_case_insensitive_name",
      "migration.sql",
    );

    const migrationSql = readFileSync(migrationPath, "utf8");

    expect(migrationSql).toContain("CREATE UNIQUE INDEX");
    expect(migrationSql).toContain(
      'ON "transaction_tags" ("workspace_id", "transaction_id", LOWER("name"))',
    );
  });

  it("adds workspace-isolated savings goals and constrained operation history", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0018_savings_goals",
      "migration.sql",
    );
    const migrationSql = readFileSync(migrationPath, "utf8");
    expect(migrationSql).toContain('CREATE TABLE "goals"');
    expect(migrationSql).toContain('CREATE TABLE "goal_operations"');
    expect(migrationSql).toContain('REFERENCES "goals"("workspace_id", "id")');
    expect(migrationSql).toContain(
      "CHECK (\"type\" IN ('deposit', 'withdrawal'))",
    );
  });

  it("adds savings balance snapshots and nullable open goal fields with consistency checks", () => {
    const migrationPath = join(
      __dirname,
      "..",
      "..",
      "..",
      "prisma",
      "migrations",
      "0034_savings_overview_and_open_goals",
      "migration.sql",
    );
    const migrationSql = readFileSync(migrationPath, "utf8");
    expect(migrationSql).toContain('CREATE TABLE "savings_balance_snapshots"');
    expect(migrationSql).toContain('"amount" BIGINT NOT NULL');
    expect(migrationSql).toContain('"pool_total_at_check" BIGINT NOT NULL');
    expect(migrationSql).toContain(
      'ALTER COLUMN "target_amount" DROP NOT NULL',
    );
    expect(migrationSql).toContain('ALTER COLUMN "target_date" DROP NOT NULL');
    expect(migrationSql).toContain(
      'ALTER COLUMN "plan_start_month" DROP NOT NULL',
    );
    expect(migrationSql).toContain(
      'CHECK ("target_amount" IS NULL OR "target_amount" > 0)',
    );
    expect(migrationSql).toContain(
      'CHECK (("plan_start_month" IS NOT NULL) = ("target_amount" IS NOT NULL AND "target_date" IS NOT NULL))',
    );
  });
});
