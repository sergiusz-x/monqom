import { Transform, Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";

const MAX_MONEY = 21_474_836.47;
const MAX_BALANCE_CHECK_MONEY = 99_999_999_999.99;

export class CreateGoalDto {
  @ApiProperty({ example: "Holiday", maxLength: 80 })
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 12000,
    minimum: 0.01,
    maximum: MAX_MONEY,
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_MONEY)
  target_amount?: number | null;

  @ApiPropertyOptional({
    example: 1500,
    minimum: 0,
    maximum: MAX_MONEY,
    default: 0,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  initial_amount?: number;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: "2027-08-19",
    format: "date",
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  target_date?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  include_current_month?: boolean;
}

export class UpdateGoalDto {
  @ApiPropertyOptional({ example: "Holiday", maxLength: 80 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Length(1, 80)
  name?: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 14000,
    minimum: 0.01,
    maximum: MAX_MONEY,
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_MONEY)
  target_amount?: number | null;

  @ApiPropertyOptional({ example: 2000, minimum: 0, maximum: MAX_MONEY })
  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  initial_amount?: number;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: "2027-10-19",
    format: "date",
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  target_date?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  include_current_month?: boolean;
}

export class ListGoalsQueryDto {
  @ApiPropertyOptional({ enum: ["true", "false"], default: "false" })
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? "true" : value === "false" ? "false" : value,
  )
  @IsIn(["true", "false"])
  include_archived?: "true" | "false";
}

export class GoalOperationDto {
  @ApiProperty({ enum: ["deposit", "withdrawal"] })
  @IsIn(["deposit", "withdrawal"])
  type!: "deposit" | "withdrawal";

  @ApiProperty({ example: 250, minimum: 0.01, maximum: MAX_MONEY })
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_MONEY)
  amount!: number;

  @ApiProperty({ example: "2026-08-19", format: "date" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @ApiPropertyOptional({ example: "Monthly transfer", maxLength: 500 })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

export class UpdateSavingsBalanceDto {
  @ApiProperty({ example: 10000, minimum: 0, maximum: MAX_BALANCE_CHECK_MONEY })
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_BALANCE_CHECK_MONEY)
  amount!: number;
}

export class SplitDepositItemDto {
  @ApiProperty({ example: "11111111-1111-4111-8111-111111111111" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  goal_id!: string;

  @ApiProperty({ example: 500, minimum: 0.01, maximum: MAX_MONEY })
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_MONEY)
  amount!: number;
}

export class SplitDepositDto {
  @ApiProperty({ example: "2026-08-19", format: "date" })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @ApiPropertyOptional({ example: "Monthly savings transfer", maxLength: 500 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Length(0, 500)
  note?: string;

  @ApiPropertyOptional({
    example: 1500,
    minimum: 0.01,
    maximum: MAX_BALANCE_CHECK_MONEY,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_BALANCE_CHECK_MONEY)
  total_amount?: number;

  @ApiProperty({ type: () => [SplitDepositItemDto], minItems: 1, maxItems: 50 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique((item: SplitDepositItemDto | null | undefined) =>
    item && typeof item === "object" && typeof item.goal_id === "string"
      ? item.goal_id.trim()
      : item,
  )
  @ValidateNested({ each: true })
  @Type(() => SplitDepositItemDto)
  items!: SplitDepositItemDto[];
}
