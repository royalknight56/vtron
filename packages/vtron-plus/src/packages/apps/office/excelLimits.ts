export const MAX_ROWS = 1_048_576;
export const MAX_COLUMNS = 16_384;
export const MAX_STORED_CELLS = 100_000;
export const MAX_OPERATION_CELLS = 100_000;

export function rangeSize({ r, c, er, ec }: { r: number; c: number; er: number; ec: number }) {
  return (er - r + 1) * (ec - c + 1);
}
