import { createHash } from "node:crypto";
import type { BareNode, BareOrganisation, BareState } from "./bare-organisation.js";
import type { CommunicationPlan } from "./communication.js";

/** What the secondary surface shows, chosen by what is being communicated. `none` is a valid answer: silence. */
export type ManifestationRenderer = "pele" | "evidence" | "comparison" | "none";
export type ManifestationAttention = "ambient" | "inspectable" | "requires_decision";
export interface LivingManifestation {
  /** Stable identity of the thing shown; does not change when its content updates. */
  semanticId: string;
  renderer: ManifestationRenderer;
  /** Canonical ids the picture is bound to (run nodes for the organisation, evidence ids for an answer). */
  bindings: string[];
  freshness: "live" | "stale" | "unknown";
  attention: ManifestationAttention;
  /** Changes only when the situation changes enough to matter (new work, or a change in how much it needs George), never on a redraw. */
  version: string;
}

const NEEDS_DECISION: readonly BareState[] = ["blocked"];
const WORTH_INSPECTING: readonly BareState[] = ["failed", "unknown", "stale", "review"];

function digest(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 12);
}

/**
 * Whether the organisation picture is worth a place beside the chat, and how loudly. Pure: no model call, no clock.
 * An idle organisation is silence; routine work is ambient; only a blocked objective asks for a decision.
 */
export function selectManifestation(org: Pick<BareOrganisation, "nodes" | "workItems">): LivingManifestation {
  const semanticId = "organisation";
  if (!org.nodes.length) return { semanticId, renderer: "none", bindings: [], freshness: "live", attention: "ambient", version: digest(["none"]) };
  const states = org.nodes.map((node: BareNode) => node.state);
  const attention: ManifestationAttention = states.some((s) => NEEDS_DECISION.includes(s)) ? "requires_decision"
    : states.some((s) => WORTH_INSPECTING.includes(s)) ? "inspectable" : "ambient";
  const freshness = states.includes("unknown") ? "unknown" : states.includes("stale") ? "stale" : "live";
  const objectives = org.nodes.filter((node) => node.id.startsWith("objective_")).map((node) => node.id).sort();
  return {
    semanticId, renderer: "pele", freshness, attention,
    bindings: org.workItems.map((node) => node.id),
    version: digest([...objectives, attention]),
  };
}

/** Where a validated answer belongs when it earns the secondary surface; reuses the plan's own identity and revision. */
export function communicationManifestation(plan: CommunicationPlan): LivingManifestation {
  const renderer: ManifestationRenderer = plan.intent.primary === "explain_cause" ? "evidence"
    : plan.intent.primary === "compare_options" ? "comparison" : "none";
  return {
    semanticId: plan.content.object.id,
    renderer,
    bindings: plan.content.sources.map((item) => item.id),
    freshness: "live",
    attention: "inspectable",
    version: plan.revision,
  };
}
