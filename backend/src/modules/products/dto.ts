import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { trim } from '../../common/trim';

export class ProductDto {
  @trim() @IsString() @IsNotEmpty() @MaxLength(150) name: string;
  @IsOptional() @IsString() cat?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) purchase?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) selling?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) wholesale?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) stock?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) threshold?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) ctn?: number;
}

export class ProductPatchDto extends PartialType(ProductDto) {
  @IsOptional() @IsString() @MaxLength(150) stockReason?:string;
  @IsOptional() @IsInt() @Min(0) expectedStock?: number;
}
