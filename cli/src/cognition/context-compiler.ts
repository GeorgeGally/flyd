import { compileConversationState, type ConversationLikeTurn } from "./conversation-state.js";
import { interpretIntent } from "./interpret.js";
import { materializeGitDigest } from "./git-distiller.js";
import { queryMemory } from "./memory.js";
import { readPresentState } from "./present-store.js";
import { materializePresentFromWork } from "./present-materializer.js";
import { renderProfile, renderNow, renderProject } from "./projections/store.js";
import type { CompiledContext } from "./types.js";
import type { JevOptions } from "./system-one/types.js";
import { fitProfile, readUserProfile } from "../lib/user-profile.js";
import { memoryPromptText } from "../council/memory-store.js";
import { resolveTasteProject, tastePromptText } from "../council/taste.js";
import { clampText } from "./context-format.js";
import { effectiveLegacyBlock, readEffectiveKnowledge } from "./effective-knowledge.js";
import { projectsPromptBlock } from "../council/projects.js";

export interface CompileContextInput {
  readOnly?: boolean;
  intent: string;
  conversation?: ConversationLikeTurn[];
  projectHint?: string;
  projectRoot?: string;
  environment?: { app?: string; documentPath?: string };
  capabilities?: string[];
  jev?: JevOptions;
}

/**
 * George's profile and curated memory as prompt blocks. Both are budgeted by
 * their own readers (readUserProfile, memoryPromptText), which keep every
 * section; nothing is cut here.
 */
export function personalPromptBlocks(ownProfile: string | null, curated: string | null): string {
  return [
    ownProfile
      ? `## George's profile (USER.md; explicit current instructions outrank stored preferences. Older versions may contain automatically learned entries; those are observations, not proof of confirmation.)\n${ownProfile}`
      : "",
    curated ? `## Flyd memory (curated by the Librarian: standing facts, decisions, commitments)\n${curated}` : "",
  ].filter(Boolean).join("\n\n");
}

export async function compileContext(input: CompileContextInput): Promise<CompiledContext> {
  const started = Date.now();
  const timings: Record<string,number> = {};
  const sources: string[] = [];
  const omissions: string[] = [];

  const tConversation = Date.now();
  const conversation = compileConversationState(input.conversation ?? [], input.intent);
  timings.conversation = Date.now()-tConversation;

  const tInterpret = Date.now();
  const interpretation = await interpretIntent(input.intent, { jev: input.jev, conversationRecap: conversation.recap });
  timings.interpret = Date.now()-tInterpret;

  if (input.projectHint && !interpretation.projectIds.includes(input.projectHint)) interpretation.projectIds.push(input.projectHint);
  for (const e of conversation.entities) {
    const id = `project:${e.toLowerCase().replace(/[^a-z0-9]+/g,"-")}`;
    if (!interpretation.projectIds.includes(id)) interpretation.projectIds.push(id);
  }

  if (input.projectRoot && !input.readOnly) {
    const tGit=Date.now();
    try { materializeGitDigest(input.projectRoot); sources.push("git"); }
    catch { omissions.push("git_distillation_failed"); }
    timings.git=Date.now()-tGit;
  }

  try { if (!input.readOnly) { materializePresentFromWork(); sources.push("work-hypothesis"); } }
  catch { omissions.push("present_materialization_failed"); }

  const tProjection = Date.now();
  // PROFILE carries canonical person/preference claims; until there are any
  // it only says so, and that sentence is not worth a place in the prompt.
  const readView = readEffectiveKnowledge();
  const profileProjection = renderProfile(readView.state);
  const profile = /^- No canonical profile claims yet\.$/m.test(profileProjection) ? "" : profileProjection;
  const nowProjection = renderNow(readView.state);
  sources.push(...(profile ? ["PROFILE"] : []), "NOW");
  if (!profile) omissions.push("profile_projection_empty");
  timings.projections=Date.now()-tProjection;

  const present = { ...readPresentState(), projection: nowProjection };
  sources.push("present");

  const tMemory=Date.now();
  const memory = await queryMemory({
    text: input.intent,
    entities: interpretation.entities,
    projectIds: interpretation.projectIds,
    temporalFrame: interpretation.temporalFrame,
    includeHistorical: interpretation.temporalFrame === "past" || interpretation.needsDeepMemory,
    projectRoot: input.projectRoot,
    useJev: true,
    jev: input.jev,
  }, readView);
  timings.memory=Date.now()-tMemory;
  sources.push("world-model","memory");

  // The legacy context bundles (~/.flyd/context) were compiled from the June
  // wiki and have not been regenerated since; USER.md, MEMORY.md and the
  // project projections carry who he is and what he is working on now.
  const projects = interpretation.projectIds
    .map((id) => ({ id, projection: renderProject(id, readView.state) }))
    .filter((item) => Boolean(item.projection));
  let ownProfile: string | null = null;
  try { ownProfile = readUserProfile(undefined, Infinity); } catch { omissions.push("user_profile_unreadable"); }
  if (ownProfile) ownProfile = effectiveLegacyBlock(ownProfile, readView);
  if (ownProfile) sources.push("USER.md");
  let curated: string | null = null;
  let boundedCurated: string | null = null;
  try { curated = memoryPromptText(undefined, new Date(), Infinity, readView); boundedCurated = memoryPromptText(undefined, new Date(), undefined, readView); } catch { omissions.push("curated_memory_unreadable"); }
  if (curated) sources.push("MEMORY.md");
  const effective = readView;
  if (curated) curated = effectiveLegacyBlock(curated, effective);
  if (boundedCurated) boundedCurated = effectiveLegacyBlock(boundedCurated, effective);
  // His taste, learned from his corrections: personal rules plus the rules of
  // the projects in play, so Flyd never makes him correct the same thing twice.
  let taste: string | null = null;
  try {
    const projectsInPlay = [...interpretation.projectIds, input.projectRoot]
      .map((hint) => resolveTasteProject(hint))
      .filter((id): id is string => Boolean(id));
    taste = tastePromptText({ projects: projectsInPlay });
  } catch { omissions.push("taste_unreadable"); }
  if (taste) sources.push("TASTE.md");
  // Each block gets its own share so one long file cannot crowd the rest out.
  // USER.md and MEMORY.md arrive already fitted section by section, so they
  // are never cut here by a plain prefix clamp.
  const profileCombined = [
    personalPromptBlocks(ownProfile ? fitProfile(ownProfile) : null, boundedCurated),
    clampText(profile, 1500),
  ].filter(Boolean).join("\n\n");

  timings.total=Date.now()-started;
  const jevTrace = interpretation.systemOne || memory.systemOne
    ? {
        model: interpretation.systemOne?.model ?? memory.systemOne?.model,
        predicates: {
          ...(interpretation.systemOne?.predicates ?? {}),
          ...(memory.systemOne?.predicates ?? {}),
        },
        latencyMs: (interpretation.systemOne?.latencyMs ?? 0) + (memory.systemOne?.latencyMs ?? 0),
        ...(interpretation.systemOne?.error || memory.systemOne?.error
          ? { error: [interpretation.systemOne?.error, memory.systemOne?.error].filter(Boolean).join("; ") }
          : {}),
      }
    : undefined;
  return {
    generatedAt: new Date().toISOString(),
    projectSummary: projectsPromptBlock(undefined, readView, { message: input.intent, history: input.conversation }),
    interpretation,
    user: { profile: profileCombined, personal: { profile: ownProfile ?? "", memory: curated ?? "", projection: profile }, ...(taste ? { taste } : {}), autonomy: [], communication: [] },
    present,
    projects,
    conversation,
    memory,
    environment: {
      app: input.environment?.app,
      documentPath: input.environment?.documentPath,
      projectRoot: input.projectRoot,
      ...(input.projectRoot ? { repository: { root: input.projectRoot, dirty: present.dirtyRepos.some((r) => r.root === input.projectRoot) } } : {}),
    },
    capabilities: input.capabilities ?? [],
    trace: { sources, timings, omissions, ...(jevTrace ? { jev: jevTrace } : {}) },
  };
}
