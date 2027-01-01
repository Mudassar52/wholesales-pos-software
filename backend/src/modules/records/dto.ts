import { Type } from 'class-transformer';
import { IsIn, IsInt, Min, IsArray, IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class SupplierDto {
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsString() contactPerson?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @Type(() => Number) @IsNumber() openingBalance?: number;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() createdAt?: string;
}
export class PurchaseDto {
  @Type(() => String) @IsString() supplierId: string;
  @IsOptional() @IsString() supplierName?: string;
  @IsOptional() @IsString() billNo?: string;
  @IsString() date: string;
  @IsOptional() @IsArray() items?: any[];
  @Type(() => Number) @IsNumber() totalAmount: number;
  @Type(() => Number) @IsNumber() paidAmount: number;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() createdAt?: string;
}
export class SupplierPaymentDto {
  @IsOptional() @IsIn(['advance', 'opening', 'payment', 'return']) kind?: string;
  @IsOptional() @IsString() purchaseId?: string;
  @IsOptional() @IsInt() @Min(0) line?: number;
  @IsOptional() @IsInt() @Min(1) qty?: number;
  @Type(() => String) @IsString() supplierId: string;
  @IsOptional() @IsString() supplierName?: string;
  @Type(() => Number) @IsNumber() amount: number;
  @IsString() date: string;
  @IsOptional() @IsString() method?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() createdAt?: string;
}
export class ExpenseDto {
  @IsString() @IsNotEmpty() title: string;
  @IsOptional() @IsString() category?: string;
  @Type(() => Number) @IsNumber() amount: number;
  @IsString() date: string;
  @IsOptional() @IsString() notes?: string;
}
export class ReturnDto {
  @IsString() @IsNotEmpty() productName: string;
  @Type(() => Number) @IsInt() @Min(1) qty: number;
  @IsString() date: string;
  @IsOptional() @IsString() time?: string;
}
export class LossDto extends ReturnDto {
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @Type(() => Number) @IsNumber() unitCost?: number;
  @IsOptional() @Type(() => Number) @IsNumber() lossValue?: number;
}
