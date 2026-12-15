/**
 * Request fields for a short, bounded Claude call (a summary, a typing suggestion): Claude 5 and later think by
 * default, which would spend the whole output budget before any answer.
 * https://platform.claude.com/docs/en/build-with-claude/thinking
 */
export function boundedThinking(model: string): Record<string, unknown> {
  if (/^claude-haiku-(?:[5-9]|\d{2})/.test(model)) return { thinking: { type: "disabled" } };
  if (/^claude-sonnet-5-5(?:-|$)/.test(model)) return { thinking: { type: "between_tools" }, output_config: { effort: "low" } };
  return {};
}

export function deepseekShortAnswer(model: string, maxTokens: number): { thinking?: { type: "disabled" } } {
  return /^deepseek-/i.test(model) && maxTokens <= 1024 ? { thinking: { type: "disabled" } } : {};
}
