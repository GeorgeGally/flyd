// The Workspace calculator's arithmetic: numbers, named variables, + - * / ^, brackets and a few functions.
// Parsed and worked out here by hand; nothing is ever handed to eval or Function.

export type FormulaResult = { value: number } | { error: string };

const FUNCTIONS: Record<string, (args: number[]) => number | string> = {
  min: (args) => (args.length ? Math.min(...args) : "min needs a value"),
  max: (args) => (args.length ? Math.max(...args) : "max needs a value"),
  abs: (args) => (args.length === 1 ? Math.abs(args[0]!) : "abs takes one value"),
  sqrt: (args) => (args.length !== 1 ? "sqrt takes one value" : args[0]! < 0 ? "sqrt of a negative number" : Math.sqrt(args[0]!)),
  floor: (args) => (args.length === 1 ? Math.floor(args[0]!) : "floor takes one value"),
  ceil: (args) => (args.length === 1 ? Math.ceil(args[0]!) : "ceil takes one value"),
  round: (args) => {
    if (args.length < 1 || args.length > 2) return "round takes a value and, if wanted, decimal places";
    const places = args.length === 2 ? args[1]! : 0;
    if (!Number.isInteger(places) || places < 0 || places > 10) return "round takes 0 to 10 decimal places";
    const scale = 10 ** places;
    return Math.round(args[0]! * scale) / scale;
  },
};

export const MAX_FORMULA_CHARS = 200;
export const VARIABLE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;

type Token = { kind: "number"; value: number } | { kind: "name"; value: string } | { kind: "symbol"; value: string };

function tokens(formula: string): Token[] | string {
  const out: Token[] = [];
  let at = 0;
  while (at < formula.length) {
    const char = formula[at]!;
    if (/\s/.test(char)) { at += 1; continue; }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(formula.slice(at));
    if (number) { out.push({ kind: "number", value: Number(number[0]) }); at += number[0].length; continue; }
    const name = /^[A-Za-z][A-Za-z0-9_]*/.exec(formula.slice(at));
    if (name) { out.push({ kind: "name", value: name[0] }); at += name[0].length; continue; }
    if ("+-*/^(),".includes(char)) { out.push({ kind: "symbol", value: char }); at += 1; continue; }
    return `"${char}" is not something a formula can hold`;
  }
  return out;
}

class Stop extends Error {}

/** Works out a formula with the given variables. Never throws: a formula that cannot be worked out says why. */
export function evaluateFormula(formula: string, variables: Record<string, number> = {}): FormulaResult {
  const text = String(formula ?? "").trim();
  if (!text) return { error: "Write a formula, such as price * quantity" };
  if (text.length > MAX_FORMULA_CHARS) return { error: `A formula is at most ${MAX_FORMULA_CHARS} characters` };
  const list = tokens(text);
  if (typeof list === "string") return { error: list };
  const known = new Map(Object.entries(variables).map(([name, value]) => [name.toLowerCase(), value]));
  let at = 0;
  let depth = 0;
  const fail = (why: string): never => { throw new Stop(why); };
  const peek = () => list[at];
  const symbol = (value: string) => { const token = peek(); if (token?.kind === "symbol" && token.value === value) { at += 1; return true; } return false; };
  const checked = (value: number) => (Number.isFinite(value) ? value : fail("The result is not a number that can be shown"));

  const primary = (): number => {
    if ((depth += 1) > 40) fail("The formula is nested too deeply");
    try {
      const token = peek();
      if (!token) return fail("The formula stops short");
      at += 1;
      if (token.kind === "number") return token.value;
      if (token.kind === "symbol" && token.value === "(") {
        const inner = sum();
        if (!symbol(")")) fail("A bracket is not closed");
        return inner;
      }
      if (token.kind === "name") {
        if (symbol("(")) {
          const run = FUNCTIONS[token.value.toLowerCase()] ?? fail(`There is no function called ${token.value}`);
          const args: number[] = [];
          if (!symbol(")")) {
            do { args.push(sum()); } while (symbol(","));
            if (!symbol(")")) fail("A bracket is not closed");
          }
          const made = run(args);
          return typeof made === "string" ? fail(made) : checked(made);
        }
        const value = known.get(token.value.toLowerCase());
        return value === undefined ? fail(`There is no value called ${token.value}`) : value;
      }
      return fail(`"${token.value}" is in the wrong place`);
    } finally { depth -= 1; }
  };
  const signed = (): number => (symbol("-") ? -signed() : symbol("+") ? signed() : power());
  // Right to left: 2 ^ 3 ^ 2 is 2 ^ 9. A minus in front applies after the power: -2 ^ 2 is -4.
  const power = (): number => { const base = primary(); return symbol("^") ? checked(base ** signed()) : base; };
  const product = (): number => {
    let value = signed();
    for (;;) {
      if (symbol("*")) value = checked(value * signed());
      else if (symbol("/")) { const by = signed(); value = by === 0 ? fail("That divides by zero") : checked(value / by); }
      else return value;
    }
  };
  const sum = (): number => {
    let value = product();
    for (;;) {
      if (symbol("+")) value = checked(value + product());
      else if (symbol("-")) value = checked(value - product());
      else return value;
    }
  };
  try {
    const value = sum();
    if (at < list.length) return { error: `"${String(list[at]!.value)}" is in the wrong place` };
    return { value: checked(value) };
  } catch (error) {
    if (error instanceof Stop) return { error: error.message };
    throw error;
  }
}
