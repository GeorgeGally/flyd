const ROUTE_NAMES: Record<string, string> = { opencode: "OpenCode", "opencode-go": "OpenCode Go", openrouter: "OpenRouter", commandcode: "CommandCode", cursor: "Cursor", codex: "Codex" };

/** A provider/model id as people say it: "anthropic:claude-sonnet-5-5" reads "Claude Sonnet 5.5", "opencode-go/gpt-6-luna" reads "GPT-6 Luna through OpenCode Go". */
export function modelName(id: string): string {
  const route = /^([a-z-]+)[:/]/i.exec(id)?.[1]?.toLowerCase();
  const bare = id.replace(/^[a-z-]+[:/]/i, "").split("/").pop() ?? id;
  if (route === "codex" && /^default$/i.test(bare)) return "Codex";
  const claude = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(bare);
  const alias = /^(opus|sonnet|haiku|fable)$/i.exec(bare);
  const gpt = /^gpt-(\d[\d.]*[a-z]?)(?:-(.+))?$/i.exec(bare);
  const word = (text: string): string => /^deepseek$/i.test(text) ? "DeepSeek" : text.charAt(0).toUpperCase() + text.slice(1);
  const said = claude ? `Claude ${word(claude[1]!)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`
    : alias ? `Claude ${word(alias[1]!)}`
      : gpt && !/realtime/i.test(bare) ? `GPT-${gpt[1]}${gpt[2] ? ` ${gpt[2].split("-").map(word).join(" ")}` : ""}`
        : /realtime/i.test(bare) ? bare : bare.split("-").map(word).join(" ");
  return route && ROUTE_NAMES[route] ? `${said} through ${ROUTE_NAMES[route]}` : said;
}
