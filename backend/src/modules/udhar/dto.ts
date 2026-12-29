import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class UdharDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @IsNotEmpty() customerId: string;
  @IsString() date: string;
  @IsIn(['udhar', 'payment']) type: string;
  @IsOptional() @IsString() desc?: string;
  @IsOptional() @IsArray() products?: any[];
  @IsOptional() @Type(() => Number) @IsNumber() total?: number;
  @IsOptional() @Type(() => Number) @IsNumber() advance?: number;
  @IsOptional() @Type(() => Number) @IsNumber() udharAmt?: number;
  @IsOptional() @IsString() relatedEntryId?: string | null;
}

export class UdharPatchDto extends PartialType(UdharDto) {}
