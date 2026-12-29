// Money is added in whole paisa so that decimal prices never drift (0.1 + 0.2 problems).
export const toPaisa = (rupees: number) => Math.round(rupees * 100);
export const fromPaisa = (paisa: number) => paisa / 100;

export const linesTotal = (lines: { qty: number; price: number }[]) =>
  fromPaisa(lines.reduce((sum, l) => sum + l.qty * toPaisa(l.price), 0));

export const subtract = (a: number, b: number) => fromPaisa(toPaisa(a) - toPaisa(b));
