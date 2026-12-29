import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsInt, IsNotEmpty, IsNumber, IsString, Min, ValidateNested } from 'class-validator';

export class ReturnLineDto {
  @IsString() @IsNotEmpty() itemId: string;
  @Type(() => Number) @IsInt() @Min(1) qty: number;
}

export class CreateReturnDto {
  /** Invoice number (or id) the goods were sold on. */
  @IsString() @IsNotEmpty() orderId: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => ReturnLineDto) items: ReturnLineDto[];
  /** Money handed back now. The rest goes to the customer's ledger (cuts udhar or becomes advance). */
  @Type(() => Number) @IsNumber() @Min(0) cashRefund: number;
}
