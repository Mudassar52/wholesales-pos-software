import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trim } from '../../common/trim';

export class CategoryDto {
  @trim() @IsString() @IsNotEmpty() @MaxLength(60) name: string;
}
