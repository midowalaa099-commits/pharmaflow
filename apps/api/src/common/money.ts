import { Prisma } from '@prisma/client';

export const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
export const ZERO = new Prisma.Decimal(0);
/** Round half-up to 2 decimals (currency minor units). */
export const round2 = (v: Prisma.Decimal) => v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
export const sum = (vals: Prisma.Decimal[]) => vals.reduce((a, b) => a.plus(b), ZERO);
