import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class OrderQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3660) days?: number;
  @IsOptional() @IsString() @MaxLength(60) search?: string;
  @IsOptional() @IsString() shopId?: string;
  @IsOptional() @IsString() salesmanId?: string;
}
