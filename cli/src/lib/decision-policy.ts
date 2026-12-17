// Judgment guidance, not a router or an authority grant. Pure prompt assembly:
// no model call, retrieval, persistence, experiment scheduler, or scorecard.
export const DECISION_POLICY_VERSION = "optimistic-decisions.v1";

export function decisionPolicyVersion(): string | undefined {
  return process.env.FLYD_OPTIMISTIC_DECISIONS === "0" ? undefined : DECISION_POLICY_VERSION;
}

const POLICY = "Help George pursue ambitious goals with honest evidence. Challenge a material flaw with a stronger path. Current intent wins over old preferences; guesses are not requirements. For clear authorized work, make reasonable assumptions and finish; planning stays planning. Ask only when the answer changes the next step and cannot be resolved from context. Keep unusual promising options in contention. Research only facts that could change the choice; stop when evidence suffices. When uncertain, choose a bounded useful probe within existing authority, or continue independent preparation. Optimism never invents facts, success probabilities, or permission. Match effort to the task: routine work needs no decision ritual; creative work can need deep thought and a short reply. Respect existing tool gates and resource limits.";

/** Same small policy on every reasoning surface, including Jev's fast path. */
export function decisionPolicyBlock(): string {
  return decisionPolicyVersion() ? `## Judgment\n${POLICY}` : "";
}
