import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

export const STATUSES = ['pending', 'approved', 'dispatched', 'completed', 'cancelled'];

export class OrderLineDto {
  @IsString() @IsNotEmpty() name: string;
  @Type(() => Number) @IsInt() @Min(1) qty: number;
  @Type(() => Number) @IsNumber() @Min(0) price: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) ctn?: number;
}

export class OrderDto {
  @IsOptional() @IsString() warehouse?: string;
  @IsOptional() @IsString() overrideReason?: string;
  @IsOptional() @IsString() customer?: string;
  @IsOptional() @IsString() shop?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() salesman?: string;
  @IsOptional() @IsIn(['Paid', 'Udaar']) payment?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) advance?: number;
  @IsOptional() @IsIn(STATUSES) status?: string;
  @IsOptional() @IsIn(['retail', 'wholesale']) priceMode?: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => OrderLineDto)
  products: OrderLineDto[];
}

export class OrderPatchDto extends PartialType(OrderDto) {}
