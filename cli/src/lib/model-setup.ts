import { chatModelChain, checkerModelChain, quickModelChain } from "./config.js";
import { claudeApiKey, claudeHeaders, spendStatus, type SpendStatus } from "./claude-spend.js";
import { loadModelRouting, modelRoutes, routeTarget } from "../runtime/model-routing.js";

/** Which model does which job right now, and where this month's Claude spend stands. */
export interface ModelSetup {
  chat: string[];
  quick: string[];
  typing: string;
  crew: string;
  /** Who checks chat-built work: another family than chat's first model when one is configured. */
  checker: string[];
  /** The design team's model: Claude through George's subscription (the claude CLI), never the metered key. */
  design: string;
  /** Image work: the only job allowed on the ChatGPT/Codex allowance. */
  images: string[];
  claude: { key: boolean; workspace: boolean; spend: SpendStatus };
  /** Providers George has allowed to bill per call; none unless he says so. */
  payPerUse: string[];
}

function safe<T>(read: () => T, fallback: T): T {
  try { return read(); } catch { return fallback; }
}

export async function modelSetup(): Promise<ModelSetup> {
  const [{ predictionModel }, { crewModel }, { claudeBinary, designModel }] = await Promise.all([
    import("../conversation-view/composer-predictions.js"),
    import("../crew/crew.js"),
    import("../command/design-claude.js"),
  ]);
  return {
    chat: safe(chatModelChain, []),
    quick: safe(quickModelChain, []),
    typing: safe(predictionModel, "unconfigured"),
    crew: safe(() => crewModel(), "claude/default"),
    checker: safe(() => checkerModelChain([chatModelChain()[0]], chatModelChain), []),
    design: safe(() => `claude CLI ${designModel()} on the subscription${claudeBinary() ? "" : " (claude CLI not found)"}`, "claude CLI opus on the subscription"),
    images: safe(() => modelRoutes("images").map((route) => routeTarget("images", route)), []),
    claude: { key: Boolean(claudeApiKey()), workspace: Object.keys(claudeHeaders()).length > 0, spend: spendStatus() },
    payPerUse: safe(() => loadModelRouting().payPerUse, []),
  };
}

export function formatModelSetup(setup: ModelSetup): string {
  const { spend } = setup.claude;
  const sources = Object.entries(spend.bySource)
    .sort(([, a], [, b]) => b.usd - a.usd)
    .map(([source, value]) => `${source} $${value.usd.toFixed(2)}`)
    .join(", ");
  return [
    "Models (first answers, the rest are fallbacks)",
    `  chat     ${setup.chat.join(" → ") || "(none)"}`,
    `  quick    ${setup.quick.join(" → ") || "(none)"}   routing, rewrites, summaries, status lines`,
    `  typing   ${setup.typing}`,
    `  crew     ${setup.crew}`,
    `  checker  ${setup.checker.join(" → ") || "(none)"}   reviews other models' work; another family when one is configured`,
    `  design   ${setup.design}`,
    `  images   ${setup.images.join(" → ") || "(none)"}`,
    `Pay-per-use keys: ${setup.payPerUse.length ? `allowed for ${setup.payPerUse.join(", ")}` : "none used; text and vision models run on a plan"}`,
    `Claude API: ${setup.claude.key ? "key set" : "no CLAUDE_API_KEY"}${setup.claude.workspace ? ", workspace set" : ""}; ${spend.month} spend $${spend.usd.toFixed(2)} of $${spend.cap}${spend.capped ? " (cap reached: on fallbacks until the 1st)" : ""}${sources ? ` (${sources})` : ""}`,
  ].join("\n");
}
