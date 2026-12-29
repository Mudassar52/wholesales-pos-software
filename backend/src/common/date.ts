const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const prettyDate = (d: Date) => `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export const prettyTime = (d: Date) => d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
export const monthLabel = (d = new Date()) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

import { BadRequestException } from '@nestjs/common';
export function dbDate(value: string) {
  const iso = String(value).replace(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    (_, d, m, y) => y + '-' + pad(+m) + '-' + pad(+d),
  );
  const date = new Date(iso + 'T00:00:00Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(iso) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== iso)
    throw new BadRequestException('Invalid calendar date');
  return date;
}
export const dayText = (date?: Date | null) => date?.toISOString().slice(0, 10) ?? '';
