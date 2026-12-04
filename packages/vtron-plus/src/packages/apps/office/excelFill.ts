import { copyCell, isFormulaCell, numericInput, type CellData } from './excelModel';

const asNumber = (cell?: CellData) => cell && !cell.type && numericInput.test(cell.v) ? Number(cell.v) : undefined;

export function fillSeries(source: (offset: number) => CellData | undefined, length: number, down: boolean) {
  const start = source(0);
  const first = asNumber(start), second = asNumber(source(1));
  let step: number | undefined;
  if (first !== undefined) {
    if (length === 1 && (start?.fmt === 'date' || start?.fmt === 'datetime')) step = 1;
    else if (length > 1 && second !== undefined) {
      step = second - first;
      for (let offset = 2; offset < length; offset++) {
        const value = asNumber(source(offset));
        if (value === undefined || Math.abs(value - (first + step * offset)) > 1e-12 * Math.max(1, Math.abs(value))) {
          step = undefined;
          break;
        }
      }
    }
  }
  const numbered = start && !isFormulaCell(start) && first === undefined && length === 1
    ? /^(.*?)([0-9]+)$/.exec(start.v) : null;

  return (index: number) => {
    const offset = (index % length + length) % length, cell = source(offset);
    if (!cell) return;
    const delta = index - offset;
    const repeated = copyCell(cell, down ? delta : 0, down ? 0 : delta);
    if (first !== undefined && step !== undefined) {
      const number = first + step * index;
      if (Number.isFinite(number)) return { ...repeated, v: String(Number(number.toPrecision(15))) };
    }
    if (numbered) {
      const number = Number(numbered[2]) + index;
      if (Number.isSafeInteger(number) && number >= 0)
        return { ...repeated, v: numbered[1] + String(number).padStart(numbered[2].length, '0') };
    }
    return repeated;
  };
}
