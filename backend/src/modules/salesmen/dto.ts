import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';
import { trim } from '../../common/trim';

export class SalesmanDto {
  @trim() @IsString() @IsNotEmpty() name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(6) password: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() cnic?: string;
  @IsOptional() @IsString() joined?: string;
  @IsOptional() @IsIn(['Active', 'active', 'Locked', 'blocked']) status?: string;
}

export class SalesmanPatchDto extends PartialType(SalesmanDto) {
  @Transform(({ value }) => value || undefined) @IsOptional() @IsString() @MinLength(6) password?: string;
}
