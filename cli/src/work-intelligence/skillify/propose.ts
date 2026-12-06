import { createHash, randomUUID } from 'node:crypto';
import { gateLearningCandidate } from '../../memory-gate.js';
import type { LearningCandidate } from '../types.js';
import type { SkillifyProposal, SkillifyProposalKind, SkillifyProposeInput } from './types.js';
import { createProposal } from './proposal-store.js';
import { recordJournalEntry } from '../outcome-journal.js';
import { canonicalizeSkillifyTargetPath } from './wiki-path.js';
import { findProcedureOutcomes, verifiedProcedureEvidence } from '../../cognition/verified-procedure.js';
import { observeRepeatedSkillCorrection } from './repeated-corrections.js';

export interface SkillifyOutcomeContext {
  verifiedEvidenceSequences?: number[];
  workSessionId: string;
  interactionId: string;
  outcomeStatus: string;
  correction?: string | null;
  domain?: string;
  /** Actual runtime skill matched during the corrected turn, not a guess from domain. */
  matchedSkillName?: string;
  /** Canonical, retained original evidence of George's correction. */
  sourceRefs?: string[];
  artifactKind?: string;
  projectName?: string;
  intent?: string;
}

function slugify(text: string): string {
  return text
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .toLowerCase()
    .slice(0, 60)
    .replace(/^-+|-+$/g, '') || 'untitled';
}

function dedupeKey(kind: SkillifyProposalKind, targetPath: string, body: string): string {
  const digest = createHash('sha256').update(body.trim()).digest('hex').slice(0, 16);
  return `${kind}:${targetPath}:${digest}`;
}

function recordProposed(proposal: SkillifyProposal): void {
  recordJournalEntry({
    entryId: `skillify-proposed-${proposal.id}`,
    interactionId: proposal.interactionId ?? proposal.id,
    workSessionId: proposal.workSessionId ?? proposal.id,
    timestamp: proposal.createdAt,
    eventType: 'skillify_proposed',
    details: {
      domain: proposal.domain,
      artifactKind: proposal.kind,
      // Do not duplicate a rejected user's original words into generic
      // journaling; a skill lesson is source-linked in its governed proposal.
      ...(proposal.kind === "skill_lesson"
        ? { lessonProposalId: proposal.id }
        : { userCorrection: proposal.body.slice(0, 200) }),
    },
  });
}

function propose(input: SkillifyProposeInput & {
  workSessionId?: string;
  interactionId?: string;
}): SkillifyProposal | null {
  if (input.kind !== "skill_lesson" && !canonicalizeSkillifyTargetPath(input.targetPath)) return null;
  if (input.kind === "skill_lesson" &&
      (!input.skillName || input.targetPath !== "skills/" + input.skillName + "/SKILL.md" || !input.sourceRefs?.length)) return null;
  const proposal = createProposal(input);
  if (proposal) recordProposed(proposal);
  return proposal;
}

function resolveDomain(ctx: SkillifyOutcomeContext): string {
  return (ctx.domain || ctx.artifactKind || 'strategy').toLowerCase();
}

export function proposeFromNaturalLanguage(params: {
  selection: string;
  domain?: string;
  workSessionId?: string;
  interactionId?: string;
}): SkillifyProposal | null {
  const content = params.selection.trim();
  if (content.length < 12) return null;

  const domain = (params.domain || 'strategy').toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'strategy';
  const targetPath = `standards/${slugify(domain)}.md`;
  const interactionId = params.interactionId ?? `nl-${randomUUID().slice(0, 8)}`;
  const workSessionId = params.workSessionId ?? interactionId;
  const body = `---
type: domain_standard
domain: ${domain}
source: skillify
provenance: natural_language:${interactionId}
---
${content}`;

  return propose({
    kind: 'domain_standard',
    targetPath,
    body,
    provenance: `natural_language:${interactionId}`,
    sourceOutcome: 'natural_language',
    domain,
    dedupeKey: dedupeKey('domain_standard', targetPath, body),
    workSessionId,
    interactionId,
  });
}

export function proposeFromOutcome(ctx: SkillifyOutcomeContext): SkillifyProposal[] {
  const proposals: SkillifyProposal[] = [];
  // A runtime skill lesson is a proposal only, never an immediate file write.
  // The actual turn must have selected the named skill AND an original event
  // must support the correction. A keyword-matched skill is not sufficient.
  if (ctx.outcomeStatus === "rejected" && ctx.correction?.trim() &&
      ctx.matchedSkillName && ctx.sourceRefs?.length) {
    const skillName = ctx.matchedSkillName;
    const targetPath = "skills/" + skillName + "/SKILL.md";
    const body = ctx.correction.trim().replace(/\s+/g, " ").slice(0, 280);
    const repetition = process.env.FLYD_SKILL_LESSON_REPEAT_GATE === "1"
      ? observeRepeatedSkillCorrection({
          skillName, correction: body, interactionId: ctx.interactionId,
          sourceRefs: ctx.sourceRefs,
        }) : null;
    const candidate = repetition && !repetition.corroborated ? null : propose({
      kind: "skill_lesson", targetPath, skillName,
      sourceRefs: repetition?.originalRefs ?? ctx.sourceRefs,
      body, provenance: "outcome:" + ctx.interactionId,
      sourceOutcome: "rejected", domain: resolveDomain(ctx),
      dedupeKey: dedupeKey("skill_lesson", targetPath, body),
      workSessionId: ctx.workSessionId, interactionId: ctx.interactionId,
    });
    if (candidate) proposals.push(candidate);
  }

  if (ctx.outcomeStatus === 'rejected') {
    if (!ctx.correction?.trim()) return proposals;

    const domain = resolveDomain(ctx);
    const targetPath = `constraints/${slugify(domain)}.md`;
    const body = `# ${domain}\n\n${ctx.correction.trim()}`;
    const created = propose({
      kind: 'constraint',
      targetPath,
      body,
      provenance: `outcome:${ctx.interactionId}`,
      sourceOutcome: ctx.outcomeStatus,
      domain,
      dedupeKey: dedupeKey('constraint', targetPath, body),
      workSessionId: ctx.workSessionId,
      interactionId: ctx.interactionId,
    });
    if (created) proposals.push(created);
    return proposals;
  }

  if (ctx.outcomeStatus === 'succeeded') {
    const domain = resolveDomain(ctx);
    const targetPath = `standards/${slugify(domain)}.md`;
    const content = ctx.correction?.trim() || ctx.intent?.trim();
    if (!content) return proposals;
    const evidence = ctx.verifiedEvidenceSequences ?? findProcedureOutcomes(domain,content);
    if (!verifiedProcedureEvidence(evidence, domain, content)) return proposals;

    const body = `---
type: domain_standard
domain: ${domain}
source: skillify
provenance: outcome:${ctx.interactionId}
---
${content}`;
    const created = propose({
      kind: 'domain_standard',
      targetPath,
      body,
      provenance: `outcome:${ctx.interactionId}`,
      sourceOutcome: 'verified_outcomes',
      knowledgeEvidence: evidence,
      domain,
      dedupeKey: dedupeKey('domain_standard', targetPath, body),
      workSessionId: ctx.workSessionId,
      interactionId: ctx.interactionId,
    });
    if (created) proposals.push(created);
    return proposals;
  }

  return proposals;
}

export function proposeFromLearningCandidate(
  candidate: LearningCandidate,
  ctx: { workSessionId: string; interactionId: string },
): SkillifyProposal | null {
  const gate = gateLearningCandidate(candidate);
  if (!gate.shouldRemember) return null;

  let kind: SkillifyProposalKind;
  let targetPath: string;
  let body: string;

  switch (candidate.source) {
    case 'correction':
      kind = 'constraint';
      targetPath = `constraints/${slugify(candidate.domain)}.md`;
      body = `# ${candidate.domain}\n\n${candidate.content}`;
      break;
    case 'accepted_standard':
      kind = 'domain_standard';
      targetPath = `standards/${slugify(candidate.domain)}.md`;
      body = `---
type: domain_standard
domain: ${candidate.domain}
source: skillify
provenance: closeout:${ctx.workSessionId}
---
${candidate.content}`;
      break;
    case 'durable_decision':
      kind = 'decision';
      targetPath = `constraints/${slugify(candidate.domain)}-decision.md`;
      body = `# Decision: ${candidate.domain}\n\n${candidate.content}`;
      break;
    default:
      return null;
  }

  return propose({
    kind,
    targetPath,
    body,
    provenance: `closeout:${ctx.workSessionId}`,
    sourceOutcome: 'closeout',
    domain: candidate.domain,
    dedupeKey: dedupeKey(kind, targetPath, body),
    workSessionId: ctx.workSessionId,
    interactionId: ctx.interactionId,
  });
}

export function proposeFromCloseoutLearnings(
  candidates: LearningCandidate[],
  ctx: { workSessionId: string; interactionId: string },
): SkillifyProposal[] {
  const proposals: SkillifyProposal[] = [];
  for (const candidate of candidates) {
    const created = proposeFromLearningCandidate(candidate, ctx);
    if (created) proposals.push(created);
  }
  return proposals;
}

export function buildSkillifyAugmentOptions(proposals: SkillifyProposal[]): Array<{ id: string; label: string }> {
  // Skill lessons need independent real-job evaluation before promotion;
  // they are intentionally not user-facing one-click approvals.
  const options = proposals.filter(p => p.kind !== "skill_lesson").map((p) => ({
    id: p.id,
    label: `Accept ${p.kind} → ${p.targetPath}`,
  }));
  options.push({ id: '__accept_all__', label: 'Accept all' });
  options.push({ id: '__decline_all__', label: 'Decline all' });
  for (const p of proposals) {
    options.push({ id: `__decline__:${p.id}`, label: `Decline ${p.id.slice(0, 8)}` });
  }
  return options;
}
