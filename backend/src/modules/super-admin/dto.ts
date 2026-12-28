import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class AdminDto {
  @IsString() @IsNotEmpty() name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(6) password: string;
  @IsOptional() @IsIn(['Basic', 'Premium', 'Enterprise']) plan?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) monthlyFee?: number;
  @IsOptional() @IsIn(['Active', 'Locked', 'Demo']) status?: string;
  @IsOptional() @IsIn(['Paid', 'Unpaid']) feeStatus?: string;
  @IsOptional() @IsString() expiryDate?: string;
  @IsOptional() @IsString() purchasedOn?: string;
  @IsOptional() @IsString() paymentStatus?: string;
  @IsOptional() @IsString() paymentMethod?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) lockedPages?: string[];
}

export class AdminPatchDto extends PartialType(AdminDto) {}

export class RenewDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(3650) days: number;
}

export class PaymentDto {
  @IsString() @IsNotEmpty() shop: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() plan?: string;
  @Type(() => Number) @IsInt() @Min(0) amount: number;
  @IsOptional() @IsString() method?: string;
  @IsOptional() @IsString() month?: string;
}

export class PayDto {
  @IsOptional() @IsString() method?: string;
}

export class AnnouncementDto {
  @IsString() @IsNotEmpty() @MaxLength(500) message: string;
}
