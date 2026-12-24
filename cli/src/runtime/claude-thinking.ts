/**
 * Request fields for a short, bounded Claude call (a summary, a typing suggestion): Claude 5 and later think by
 * default, which would spend the whole output budget before any answer.
 * https://platform.claude.com/docs/en/build-with-claude/thinking
 */
export function boundedThinking(model: string): Record<string, unknown> {
  if (/^claude-haiku-(?:[5-9]|\d{2})/.test(model)) return { thinking: { type: "disabled" } };
  if (/^claude-sonnet-5-5(?:-|$)/.test(model)) return { thinking: { type: "between_tools" }, output_config: { effort: "low" } };
  // Any other current Claude cannot have thinking switched off: keep it to the lowest effort.
  if (thinksAnyway(model)) return { thinking: { type: "adaptive" }, output_config: { effort: "low" } };
  return {};
}

/** Room a bounded call asks for: at least 1,024 tokens when the model thinks inside that limit, or it may answer nothing. */
export function boundedOutputTokens(model: string, wanted: number): number {
  return thinksAnyway(model) ? Math.max(wanted, BOUNDED_THINKING_FLOOR) : wanted;
}

const BOUNDED_THINKING_FLOOR = 1024;

function thinksAnyway(model: string): boolean {
  return /^claude-(?:opus|sonnet|fable|mythos)-(?:[5-9]|\d{2})/.test(model) && !/^claude-sonnet-5-5(?:-|$)/.test(model);
}

export function deepseekShortAnswer(model: string, maxTokens: number): { thinking?: { type: "disabled" } } {
  return /^deepseek-/i.test(model) && maxTokens <= 1024 ? { thinking: { type: "disabled" } } : {};
}
