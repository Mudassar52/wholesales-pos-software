import { check } from '../records/supplier-account';
export function word(s: unknown) {
  check(typeof s === 'string' && s.trim() && s.length <= 160, 'Enter a valid name, reference or reason');
  return s.trim();
}
export function amount(n: unknown, zero = false) {
  check(
    typeof n === 'number' && /^\d{1,10}(\.\d{1,2})?$/.test(String(n)) && (zero ? n >= 0 : n > 0),
    'Invalid amount. Use up to two decimals',
  );
  return n;
}
export function qty(n: unknown) {
  check(
    typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 10000000,
    'Enter a positive whole quantity',
  );
  return n;
}
