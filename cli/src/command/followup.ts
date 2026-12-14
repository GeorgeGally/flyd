import { join, isAbsolute } from "node:path";
import { lstatSync } from "node:fs";
import { readObjective } from "./cos/objectives.js";
import { originalBriefSourcesAuthorized } from "./cos/project-attempts.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { dispatchCodingDomain, type CodingDomainDispatch } from "./coding.js";
import { dispatchKnowledgeDomain } from "./librarian.js";
import { readDomainRun } from "./store.js";
import type { DomainRun } from "./types.js";

function parentContext(parent: DomainRun): string {
  const result = parent.result;
  if (!result) return `Prior run ${parent.id} has no completed result yet.`;
  return [
    `Prior run ${parent.id} brief: ${result.brief}`,
    result.recommendation ? `Prior recommendation: ${result.recommendation.action}${result.recommendation.reasoning ? ` — ${result.recommendation.reasoning}` : ""}` : "",
    `Prior detailed report:\n${result.detailedReport}`,
    result.evidence.length ? `Prior evidence:\n${result.evidence.join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

export async function dispatchDomainFollowup(input: {
  parentRunId: string;
  question: string;
  background?: boolean;
  /** The project George asked from, when the parent's own request named none. */
  project?: { name?: string; root?: string };
}): Promise<DomainRun | Extract<CodingDomainDispatch, { status: "refused" }>> {
  const parent = readDomainRun(input.parentRunId);
  if (!parent) throw new Error(`Unknown domain run ${input.parentRunId}`);
  const question = input.question.trim();
  if (!question) throw new Error("Follow-up question is required");
  const context = parentContext(parent);
  const intendedOutcome = [
    `Answer George's follow-up about prior domain run ${parent.id}: ${question}`,
    "Do not redo unrelated work. Inspect the prior reasoning/evidence, ask specialists only where needed, and explain any change of conclusion.",
    context,
  ].join("\n\n");
  const doneWhen = [
    "the follow-up question is answered directly",
    "material reasoning and evidence from the prior run are preserved or explicitly corrected",
    "remaining uncertainty or a required decision is explicit",
  ];

  if (parent.request.domain === "coding") {
    const dispatched = await dispatchCodingDomain({
      originalMessage: question,
      intendedOutcome,
      doneWhen,
      source: "system",
      parentRequestId: parent.id,
      contextRefs: [`domain:${parent.id}`],
      ...(parent.request.project ? { project: parent.request.project } : {}),
      ...(parent.request.skill ? { skill: parent.request.skill } : {}),
    });
    return dispatched.status === "accepted" ? dispatched.run : dispatched;
  }
  if (parent.request.domain === "knowledge") {
    return dispatchKnowledgeDomain({
      originalMessage: question,
      intendedOutcome,
      doneWhen,
      parentRequestId: parent.id,
      contextRefs: [`domain:${parent.id}`],
      background: input.background,
    });
  }
  if (parent.request.domain === "creative") return designFollowup(parent, question, input.project ? { project: input.project } : {});
  throw new Error(`No domain boss supports follow-ups for ${parent.request.domain} yet`);
}

/**
 * George's answer to a presented lab goes back to the Creative Director: naming
 * a version with the project known builds it for real; anything else is
 * another round, with his words and the last lab as the new brief. `pick` says
 * which version he chose when that is already known (a version marked final on
 * the board), null when he chose none (notes only); left out, it is read from
 * his words, and failing that, when his words ask to build it, it is the version
 * he marked final on the board, used once.
 * `project` is where to build when the lab named none; a round keeps the lab's own. `requestId` makes a
 * replayed answer the same run, not a second one. `objectiveId` is the objective that adopts the run.
 */
export async function designFollowup(parent: DomainRun, question: string, options: { pick?: number | null; requestId?: string; project?: { name?: string; root?: string }; objectiveId?: string } = {}): Promise<DomainRun> {
  const { dispatchDesignMate, labDir, labsDir, readContext, readLab, shotPaths, writeLab, contextImages } = await import("./design-mate.js");
  // The original references and their consent lineage remain part of EVERY
  // derivative, including a picked-version build. A domain:parent reference
  // alone is insufficient to revoke derivatives when an attachment is erased.
  const originals = parent.request.contextRefs ?? [];
  const sourceMissing = originals.some((ref) => {
    if (!isAbsolute(ref)) return false;
    try { return !lstatSync(ref).isFile(); } catch { return true; }
  });
  const shown = readContext(parent.id);
  const missingImages = contextImages(shown).missing;
  const missingCurrentShots = (shown.shots ?? []).some((path) => {
    try { return !lstatSync(path).isFile(); } catch { return true; }
  });
  if (sourceMissing || missingImages.length || missingCurrentShots) {
    throw new Error("Original design references are missing or revoked. Reattach them before another round.");
  }
  // File existence is not source consent: an erased chat/event also invalidates
  // the original. A retained Liesel board cannot resurrect revoked evidence.
  const sourceStore = new IntelligenceEventStore();
  try {
    const objective = parent.request.objectiveId
      ? readObjective(parent.request.objectiveId) : null;
    const trace = objective ?? {
      origin: { surface: "view" as const },
      createdAt: parent.createdAt,
      contextRefs: originals,
    };
    if (!originalBriefSourcesAuthorized(trace, sourceStore)) {
      throw new Error("Original design sources were revoked; reattach your references before another round.");
    }
  } finally { sourceStore.close(); }
  const lab = readLab(parent.id);
  const named = options.pick !== undefined ? null
    : question.match(/\bv(?:ersion)?\s*([1-9])\b/i) ?? question.match(/\b(?:build|go with|pick)\s+([1-9])(?=\s*(?:$|[.,!?;:]|\s(?:into|in|to|for|on)\b))/i);
  const project = parent.request.project?.root ? parent.request.project : options.project ?? parent.request.project;
  const root = project?.root;
  const fromPick = options.pick === undefined && !named && Boolean(root) && lab?.picked !== undefined && /\b(?:build|go with)\s+(?:it|that|the one)(?=\s*(?:$|[.,!?;:]|\s(?:into|in|to|for|on)\b))/i.test(question);
  const chosen = options.pick !== undefined ? options.pick : named ? Number(named[1]) : fromPick ? lab!.picked! : null;
  const version = chosen === null ? undefined : lab?.versions.find((item) => item.n === chosen);
  const common = {
    originalMessage: question,
    parentRequestId: parent.id,
    contextRefs: [...new Set([`domain:${parent.id}`, ...originals])],
    ...(options.requestId ? { requestId: options.requestId } : {}),
    ...(options.objectiveId ? { objectiveId: options.objectiveId } : {}),
  };
  if (version && root) {
    const built = dispatchDesignMate({
      ...common,
      project,
      intendedOutcome: `Build "${version.name}" (V${version.n} from the lab "${parent.request.intendedOutcome}") for real in the project. ${version.idea}`,
      doneWhen: [`the project shows ${version.name} as designed`, "the project's own checks still pass"],
      build: { reference: { page: join(labDir(parent.id), `v${version.n}.html`), shot: shotPaths(parent.id, version).desktop, name: version.name, ...(lab?.audience ? { audience: lab.audience } : {}) } },
    });
    if (fromPick) writeLab(parent.id, { ...lab!, picked: undefined }, labsDir());
    return built;
  }
  // Another round works from what the first was shown: the screenshots of what exists, the images George
  // supplied and the real content. Each image is checked again as the new lab is made.
  return dispatchDesignMate({
    ...common,
    ...(shown.shots?.length || shown.references?.length || shown.unreadable?.length || shown.content ? { context: shown } : {}),
    ...(parent.request.project ? { project: parent.request.project } : {}),
    intendedOutcome: `${parent.request.intendedOutcome} - another round. George said: "${question}"${lab ? `\nLast round's brief: ${lab.brief}\nLast round: ${lab.versions.map((item) => `V${item.n} ${item.name} (${item.score}/10): ${item.idea}`).join("; ")}` : ""}`,
    doneWhen: parent.request.doneWhen,
  });
}
