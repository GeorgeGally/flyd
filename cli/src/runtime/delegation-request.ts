import { randomUUID } from "node:crypto";

/**
 * Canonical handoff from Flyd intent resolution into the execution runtime.
 *
 * This is deliberately a task request, not a second task/delegation model.
 * The runtime remains authoritative for AgentTask, TaskGrant, assignments,
 * workers, verification, integration, and completion.
 */
export interface RuntimeTaskRequest {
  requestId: string;
  invocationId?: string;
  intendedOutcome: string;
  taskIntent: "scout" | "ship";
  projectRoot: string | null;
  observationRefs: string[];
  contextSnapshot: Record<string, unknown>;
  requestedCapabilities: string[];
  confirmationRequired: true;
  source: "manifest" | "cli" | "voice" | "system";
}

export function buildRuntimeTaskRequest(input: {
  intent: string;
  contextSnapshot?: Record<string, unknown>;
  observationRefs?: string[];
  projectRoot?: string | null;
  invocationId?: string;
  source?: RuntimeTaskRequest["source"];
  taskIntent?: RuntimeTaskRequest["taskIntent"];
}): RuntimeTaskRequest {
  const intendedOutcome = input.intent.trim();
  if (!intendedOutcome) throw new Error("Runtime task request requires an intended outcome");

  return {
    requestId: `task-request-${randomUUID()}`,
    invocationId: input.invocationId,
    intendedOutcome,
    taskIntent: input.taskIntent ?? "ship",
    projectRoot: input.projectRoot ?? null,
    observationRefs: [...new Set(input.observationRefs ?? [])],
    contextSnapshot: input.contextSnapshot ?? {},
    requestedCapabilities: input.taskIntent === "scout"
      ? ["analysis", "review"]
      : ["analysis", "implementation", "testing"],
    confirmationRequired: true,
    source: input.source ?? "manifest",
  };
}
