import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class BookingDto {
  @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsString() @IsNotEmpty() @MaxLength(30) phone: string;
  @IsOptional() @IsString() @MaxLength(150) business?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(40) plan?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
}

export class BookingStatusDto {
  @IsString() @MaxLength(30) status: string;
}
