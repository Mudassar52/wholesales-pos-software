import { PartialType } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { trim } from '../../common/trim';

export class ShopDto {
  @trim() @IsString() @IsNotEmpty() @MaxLength(150) name: string;
  @IsOptional() @IsString() owner?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() cnic?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsIn(['active', 'blocked']) status?: string;
}

export class ShopPatchDto extends PartialType(ShopDto) {}
