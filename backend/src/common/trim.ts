import { Transform } from 'class-transformer';

/** Trims string input before validation. */
export const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
