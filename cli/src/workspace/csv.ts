// Comma-separated text for the Workspace table: read and written by the usual rules (RFC 4180), within the table's own limits.

/** Whether a table read by `parseCsv` had more than the limits keep. */
export function csvExceeds(text: string, limits = { rows: 201, columns: 12, cell: 500 }): boolean {
  const all = parseCsv(text, { rows: Infinity, columns: Infinity, cell: Infinity });
  return all.length > limits.rows || all.some((row) => row.length > limits.columns || row.some((cell) => cell.length > limits.cell));
}

export function parseCsv(text: string, limits = { rows: 201, columns: 12, cell: 500 }): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = String(text ?? "").replace(/^﻿/, "");
  const endCell = () => { if (row.length < limits.columns) row.push(cell.slice(0, limits.cell)); cell = ""; };
  const endRow = () => { endCell(); if (rows.length < limits.rows) rows.push(row); row = []; };
  for (let at = 0; at < source.length; at++) {
    const char = source[at]!;
    if (quoted) {
      if (char === '"' && source[at + 1] === '"') { cell += '"'; at += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === ",") endCell();
    else if (char === "\n" || char === "\r") { if (char === "\r" && source[at + 1] === "\n") at += 1; endRow(); }
    else cell += char;
  }
  if (cell !== "" || row.length) endRow();
  return rows.filter((cells) => cells.some((value) => value !== ""));
}

export function toCsv(rows: string[][]): string {
  // A cell that a spreadsheet would run as a formula is written as plain text. A plain number, signed or not, is left alone.
  const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const safe = (value: string) => (/^[=+\-@\t\r]/.test(value) && !number.test(value) ? `'${value}` : value);
  const one = (value: string) => { const text = safe(String(value ?? "")); return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
  return rows.map((row) => row.map(one).join(",")).join("\r\n") + "\r\n";
}
