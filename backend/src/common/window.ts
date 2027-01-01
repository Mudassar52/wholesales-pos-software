import { BadRequestException } from '@nestjs/common';
export function windowOf(page: string, size: number) {
  if (typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) throw new BadRequestException('Invalid page');
  return { skip: (Number(page) - 1) * size, take: size };
}
