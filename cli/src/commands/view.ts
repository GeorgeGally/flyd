import { execFile } from "node:child_process";
import type { Command } from "commander";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PA_CHAT_VOICE } from "../lib/pa-voice.js";
import { answerWithCommunication } from "../conversation-view/communication.js";
import { ArtefactFeed } from "../conversation-view/artefact.js";
import { taskRepoReader } from "../conversation-view/task-ids.js";
import { artefactJudgeFromEnv } from "../conversation-view/artefact-judge.js";
import { semanticJudgeFromEnv } from "../conversation-view/semantic-judge.js";
import { importanceJudgeFromEnv } from "../conversation-view/importance-judge.js";
import { ArtefactVoice, defaultVoiceCache } from "../conversation-view/artefact-voice.js";
import { ClaudeCodeTranscriptSource, FIRSTMATE_PROJECT_DIR, resolveProjectDir } from "../conversation-view/claude-code-source.js";
import { CrewProgress } from "../conversation-view/crew-progress.js";
import { FirstmateInbox } from "../conversation-view/firstmate-inbox.js";
import { FlydDesk, type Answerer, type Complete, type Seer } from "../conversation-view/flyd-desk.js";
import { flydBrief } from "../conversation-view/flyd-brief.js";
import { executiveConversationSource } from "../conversation-view/executive-source.js";
import { FlydConversationSource } from "../conversation-view/flyd-source.js";
import { defaultProjectTagFile, ProjectTagger } from "../conversation-view/project-tagger.js";
import { threadCatalogue } from "../conversation-view/project-tags.js";
import { ProjectThreads, withProjectThreads, type ThreadFeed } from "../conversation-view/project-threads.js";
import { QuestionGone, type ConversationMessage, type ConversationSource } from "../conversation-view/types.js";
import { playKind, StateOfPlay } from "../lib/state-of-play.js";
import { deliverNotificationLine } from "../runtime/agenda.js";
import { inFlydsVoice } from "../conversation-view/flyd-voice.js";
import { AnswerInterpreter, defaultInterpretationCache } from "../conversation-view/interpret.js";
import { memoryLookup } from "../conversation-view/living.js";
import { defaultProviders, defaultSummaryCache, ReplySummarizer } from "../conversation-view/summaries.js";
import { claudeApiKey } from "../lib/claude-spend.js";
import { getKey } from "../lib/config.js";
import { readProjects } from "../council/projects.js";
import { relayMayShow } from "../council/reply-review.js";
import { firstmateHome } from "../lib/firstmate-home.js";
import { PlanUsageReader } from "../conversation-view/plan-usage.js";
import { MachinesBoard } from "../conversation-view/machines.js";
import { WeatherReader } from "../conversation-view/weather.js";
import { WeekReader } from "../conversation-view/week.js";
import { ActivityReader } from "../conversation-view/activity.js";
import { WhatsAppPairing } from "../connectors/whatsapp-pairing.js";
import { MemoryReader } from "../conversation-view/memory.js";
import { OvertakenCalls } from "../conversation-view/overtaken.js";
import { StaleCallJudge } from "../conversation-view/stale-calls.js";
import { FirstmateHoldCheck } from "../conversation-view/hold-check.js";
import { RetiredCards } from "../conversation-view/retired-cards.js";
import { settleClosedRuns } from "../command/run-closure.js";
import { rememberRunModels } from "../conversation-view/run-models.js";
import { ConversationViewServer, DEFAULT_VIEW_PORT, VIEW_HOST } from "../conversation-view/server.js";
import { LiveStaffSession, readStaffView } from "../command/fleet-monitor.js";
import { listDomainRuns, readDomainRun } from "../command/store.js";
import { isOpen, isSettled } from "../command/run-state.js";
import { sendRunMessage } from "../command/messages.js";
import { tellWork } from "../command/cos/steer.js";
import { listObjectives, mutateObjective, readObjective } from "../command/cos/objectives.js";
import type { Objective } from "../command/cos/types.js";
import { FLYD_ORIGINATED_TASK, flydOriginatedRequest, type DomainRun } from "../command/types.js";
import { cosRequestIds, namesOwnedWork, readCosOwners, recentObjectiveWork } from "../conversation-view/cos-jobs.js";
import { NOTE_ALREADY_SENT, processFirstmateChanges, authorityForStaffRun, STAFF_COORDINATION_POLICY } from "../intelligence/executive/firstmate-decision.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { notesSentToBoss, readExecutiveDecision, resolveExecutiveDecision, takeBackSettledDecision } from "../intelligence/executive/decision-step.js";
import { STANDING_RULES_POLICY, standingPreferences } from "../intelligence/executive/standing-rules.js";
import { deliverBossNote } from "../command/scheduler.js";
import { CognitiveCurator } from "../cognition/curator/curator.js";
import { runCuratorSweep } from "../cognition/curator/reconcile.js";
import { autonomyLevel } from "../runtime/tool-policy.js";
import { PHONE_PORT, startPhoneCompanion } from "../mobile/companion.js";
import { SURFACE_PORT } from "../evidence/compose-surface.js";

export interface ViewOptions {
  project?: string;
  session?: string;
  port?: number;
  open?: boolean;
}

const PORT_ATTEMPTS = 10;

export async function listenNear(server: Pick<ConversationViewServer, "listen">, port: number, explicit: boolean): Promise<number> {
  if (explicit && port === PHONE_PORT) throw new Error(`Port ${PHONE_PORT} is kept for your phone. Pick another port.`);
  for (let attempt = 0; ; attempt += 1) {
    if (!explicit && [PHONE_PORT, SURFACE_PORT].includes(port + attempt)) continue;
    try {
      return await server.listen(port + attempt);
    } catch (error) {
      const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
      if (!busy || explicit || attempt + 1 >= PORT_ATTEMPTS) throw error;
    }
  }
}

/**
 * The shape Flyd's own answers may take in the view, said to the model on
 * these turns only; one it does not choose is prose.
 */
// Every answer in the view is said as his PA would say it: plain prose, outcome first, no report labels.
// The old forced Expected/Observed/Cause/Evidence/Next form is what turned answers into engineering reports.
const FORM_PROMPT = `This answer is in the Flyd conversation view.\n${PA_CHAT_VOICE}\nWhen grounded findings or a comparison benefit from an interface, use describe_answer to provide facts, evidence and relationships before the final takeaway. The surface chooses presentation. Ordinary conversation needs no structure.`;

/**
 * Flyd's own assistant turn, as agenda items and background jobs run one: nobody is there to approve actions.
 * Each step it takes is said under his question as it happens.
 */
export const answerAsFlyd: Answerer = async (question, history, onStep, turn) => answerWithCommunication(question, async (onAnswerContent) => {
  const [{ respondToConversation }, { retrieveAgentMemory, loadAgentSituation }, { refreshRepoRegistry }] = await Promise.all([
    import("../runtime/conversation-responder.js"), import("./code.js"), import("../runtime/repo-registry.js"),
  ]);
  const situation = await loadAgentSituation().catch(() => null);
  const crossRepo = await refreshRepoRegistry(situation?.projectRoot).catch(() => []);
  onStep?.("Remembering what I know about this", memoryLookup(question));
  // This window's own turns are already its history; memory brings the threads before it.
  const memory = await retrieveAgentMemory(question, turn ? { excludeConversationSessionId: turn.source.sessionId } : {}).catch(() => ({ verdict: "insufficient" as const, matches: [] }));
  const article = turn ? await articleForTurn(turn.source.sessionId, question) : undefined;
  let deferred: false | "gone" | "kept" = false;
  const text = await respondToConversation({ onAnswerContent, ...(turn ? { onDeferred: (kept) => { deferred = kept ? "kept" : "gone"; }, source: turn.source, sessionId: turn.source.sessionId, turnNumber: turn.turnNumber, onPreparation: turn.onPreparation, onInteraction: turn.onInteraction, onUnderstanding: turn.onUnderstanding, onArtefact: turn.onArtefact, onLookups: turn.onLookups, ...(turn.onDraft ? { onDraft: turn.onDraft } : {}), onMutation: turn.onMutation, ...(turn.askUser ? { askUser: turn.askUser } : {}), ...(turn.outside ? { outside: true } : {}), ...(turn.attached ? { attached: turn.attached } : {}), ...(turn.attachmentRefs?.length ? { attachmentRefs: turn.attachmentRefs } : {}), ...(turn.targetTaskId ? { targetTaskId: turn.targetTaskId } : {}), ...(turn.jobComment ? { jobComment: turn.jobComment } : {}), ...(turn.scope ? { chatScope: turn.scope } : {}) } : {}), ...(article ? { article } : {}), message: question, history, memory, situation, crossRepo, onToken: () => {}, ...(onStep ? { onActivity: onStep } : {}), formPrompt: FORM_PROMPT });
  // Assigned inside the callback, so TypeScript cannot see it change.
  const handedOn = deferred as false | "gone" | "kept";
  if (handedOn === "gone") return { deferred: true };
  if (handedOn === "kept") return { deferred: true, reply: text };
  // Quiet design companionship: already-curated, sourced references become
  // an ambient card, never a second spoken answer or a new remote search.
  if (turn && /\b(?:design|visual|branding|typography|graphic|animation|render|generative|art direction)\b/i.test(question)) {
    await import("../runtime/proactive-care.js")
      .then(({ prepareCreativeForConversation }) => { prepareCreativeForConversation(question); })
      .catch(() => undefined);
  }
  return text;
});

/** Whether George asked why something failed, rather than reporting it. */
export function asksWhy(question: string): boolean {
  return question.split(/(?<=[.!?])\s+|\n+/).some((sentence) => {
    const said = sentence.trim();
    return WHY_OPENING.test(said) || (said.endsWith("?") && WHY_ASKED.test(said));
  });
}

const WHY = String.raw`(?:why|how come|what (?:went wrong|happened|caused)|what'?s (?:the )?cause)\b`;
const WHY_OPENING = new RegExp(`^${WHY}`, "i");
const WHY_ASKED = new RegExp(`\\b${WHY}`, "i");

/** The article this turn is grounded in; none for an off-topic question or an unreadable page, so the turn takes the ordinary path with its tools. */
async function articleForTurn(sessionId: string, question: string): Promise<{ title: string; url: string; text: string } | undefined> {
  const [{ articleTurnFor }, { FLYD_DIR }] = await Promise.all([
    import("../conversation-view/article-chat.js"),
    import("../lib/config.js"),
  ]);
  return articleTurnFor(FLYD_DIR, sessionId, question);
}

function runCouncilAfterTurn(turn: { sessionId: string; user: string; assistant: string; recordInCognition?: boolean }): void {
  void (async () => {
    if (turn.recordInCognition) {
      const curator = new CognitiveCurator();
      try {
        curator.recordConversationTurn({ sessionId: `view:${turn.sessionId}`, user: turn.user, assistant: turn.assistant });
      } finally {
        curator.close();
      }
      await runCuratorSweep().catch(() => undefined);
    }
    const { runCouncilInBackground } = await import("../council/council.js");
    runCouncilInBackground();
  })().catch(() => undefined);
}

function flydDesk(): FlydDesk {
  return new FlydDesk({ answer: answerAsFlyd, see: screenshotsSeen, afterTurn: runCouncilAfterTurn });
}

/** What the screenshots he attached to a question show, read by a vision model. */
const screenshotsSeen: Seer = async (question, images, onStep) => {
  onStep?.(images.length === 1 ? "Looking at your screenshot" : "Looking at your screenshots");
  const { quickQuery } = await import("../lib/llm.js");
  const prompt = [
    `George attached ${images.length === 1 ? "this screenshot" : "these screenshots"} to his question: "${question.slice(0, 1_000)}"`,
    "Say exactly what they show that bears on it: any text, errors, numbers and names word for word, and what is on screen. Describe only; do not answer.",
  ].join("\n\n");
  const seen = await quickQuery(prompt, { images: images.map((image) => `data:${image.mediaType};base64,${image.data}`), source: "commands/view" })
    .then((text) => text.trim())
    .catch(() => "");
  return seen
    ? `[What the screenshot he attached shows: ${seen}]`
    : "[He attached a screenshot that could not be read; say so if the answer depends on it.]";
};

function openInBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  execFile(command, [url], () => {});
}

/**
 * His answer about objective-owned work goes through its objective: told to the work while it can hear it,
 * recorded on the objective once the work settled, never sent as new work. Returns the evidence of where it went.
 */
export async function answerObjectiveRun(run: Pick<DomainRun, "id" | "request">, message: string): Promise<string> {
  const objectiveId = run.request.objectiveId!;
  const sent = await tellWork({ objectiveId, runId: run.id, kind: "decision", message });
  if (sent.delivered) return `objective:${objectiveId}`;
  const settled = (objective: Objective | null) => objective?.status === "done" || objective?.status === "cancelled";
  if (!settled(readObjective(objectiveId))) throw new Error(sent.ask || "The Chief of Staff could not deliver that answer to the work");
  const recorded = mutateObjective(objectiveId, (current) => settled(current) ? { ...current!, flydNotes: [current!.flydNotes, `Later from George (decision on ${run.id}): ${message}`].filter(Boolean).join("\n") } : null);
  if (!settled(recorded)) throw new Error("Flyd could not record that answer on its work");
  return `objective:${objectiveId}`;
}

/** Said in place of a Firstmate wake report while the Chief of Staff's work cannot be read. */
export const WAKE_OWNER_UNAVAILABLE = "A coding report came in, but Flyd can't confirm just now whether the Chief of Staff owns that work, so it is held back until it can.";

/** A Firstmate wake report that names objective-owned work stays with the Chief of Staff; one that cannot be checked says so. */
export function firstmateWakeOwner(text: string, owned: ReadonlyMap<string, string> | null): "shown" | "objective" | "unverified" {
  if (owned === null) return "unverified";
  return namesOwnedWork(text, owned) ? "objective" : "shown";
}

/** Firstmate's messages as the threads read them: wake reports about objective-owned work are kept backstage. */
export function withoutCosWakes(messages: ConversationMessage[], owned: ReadonlyMap<string, string> | null): ConversationMessage[] {
  return messages.flatMap((message) => {
    if (!message.wake) return [message];
    const owner = firstmateWakeOwner(message.text, owned);
    return owner === "objective" ? [] : owner === "unverified" ? [{ ...message, text: WAKE_OWNER_UNAVAILABLE }] : [message];
  });
}

function cosRequestsForView(): ReadonlySet<string> | null {
  try {
    const work = recentObjectiveWork(listDomainRuns(undefined, true), listObjectives(undefined, true));
    return cosRequestIds(work.runs, work.objectives);
  } catch { return null; }
}

/** The threads over everything he has said: Flyd's conversations, and firstmate's session transcripts beside them, read only. */
function withThreads(source: ConversationSource, flyd: FlydConversationSource, transcript?: ClaudeCodeTranscriptSource): ConversationSource {
  const firstmateDir = resolveProjectDir(FIRSTMATE_PROJECT_DIR);
  const firstmate = transcript ?? (existsSync(firstmateDir) ? new ClaudeCodeTranscriptSource({ projectDir: firstmateDir }) : undefined);
  const feeds: ThreadFeed[] = [
    ...(transcript ? [] : [{ volatile: true, sessions: () => flyd.listSessions(), read: (id: string) => flyd.read(id), image: (session: string, id: string) => flyd.image(session, id) }]),
    ...(firstmate ? [{
      sessions: () => firstmate.listSessions(),
      read: async (id: string) => {
        const snapshot = await firstmate.readHistory(id);
        const messages = withoutCosWakes(snapshot.messages, readCosOwners());
        notePlay(messages);
        return { ...snapshot, messages };
      },
      image: (session: string, id: string) => firstmate.image(session, id),
      // A reply to what he said is never kept back; a wake's report passes the check every relay passes.
      shows: (message: ConversationMessage) => !message.wake || message.text === WAKE_OWNER_UNAVAILABLE || relayMayShow(inFlydsVoice(message.text)),
      revision: () => firstmate.exchanges().map((exchange) => `${exchange.question.id}:${exchange.answer?.id ?? ""}`).join(","),
    }] : []),
  ];
  let registry = "";
  try { registry = readFileSync(join(firstmateHome(), "data", "projects.md"), "utf8"); } catch { /* No firstmate here: Flyd's own list is enough. */ }
  const registered = readProjects();
  const projects = threadCatalogue(registry, registered);
  // firstmate's round-ups are the state of his work: Flyd keeps each project's newest
  // and tells him in its own short words (lib/state-of-play.ts), never the raw report.
  const play = new StateOfPlay();
  const read = new Set<string>();
  const notePlay = (messages: ConversationMessage[]) => {
    for (const message of messages) {
      if (message.role !== "assistant" || read.has(message.id) || message.text === WAKE_OWNER_UNAVAILABLE) continue;
      read.add(message.id);
      try {
        // What landed or needs him rings once, a project at a time; only a line he saw whole counts as told, the rest waits for his next briefing.
        for (const news of play.record(message, projects)) {
          const kind = playKind([news]);
          if (!kind || process.env.VITEST) continue;
          void deliverNotificationLine("Flyd", news.line, kind, news.project)
            .then(({ outcome, line }) => { if (outcome === "shown" && line?.toLowerCase() === news.line.toLowerCase()) play.markTold([news]); })
            .catch(() => undefined);
        }
      } catch { /* The state of play is Flyd's own notebook; the threads go on without it. */ }
    }
  };
  // A note that opened a run is about the run's project: its request names it, or its code root does.
  // A run's request never changes, so each is read once.
  const runProjects = new Map<string, string | undefined>();
  const runProject = (message: ConversationMessage): string | undefined => {
    if (!message.run) return undefined;
    if (runProjects.has(message.run)) return runProjects.get(message.run);
    let named: string | undefined;
    try {
      const run = readDomainRun(message.run);
      named = run?.request.project?.name ?? run?.request.project?.root;
      // A run not written yet may be read again on a later merge.
      if (run) runProjects.set(message.run, named);
    } catch { /* unreadable: the words and the cheap model still place it */ }
    return named;
  };
  // What neither the words nor the metadata place goes to Flyd's own cheap model, a batch at a time.
  const tagger = process.env.VITEST ? undefined : new ProjectTagger({
    names: projects.map((project) => project.name),
    file: defaultProjectTagFile(),
    classify: async (prompt) => (await import("../lib/llm.js")).quickQuery(prompt, { json: true, source: "conversation-view/project-tags" }),
  });
  // A known firstmate task id in the words places the line by the repo that task runs in.
  const taskRepo = taskRepoReader();
  const metadata = (message: ConversationMessage): string | undefined => runProject(message) ?? taskRepo(message.text);
  const threads = new ProjectThreads({ feeds, projects, registered, metadata, ...(tagger ? { tagger } : {}) });
  threads.start();
  return withProjectThreads(source, threads);
}

/**
 * The feed's safety checks, built whenever firstmate's inbox is there: never behind a flag the app does not pass.
 * (22 Oct to 14 Nov they were built only with --session, which Flyd.app never passes, so none ever ran.)
 * Overtaken calls are closed with the staff (FLYD_CLOSE_OVERTAKEN=0 off), old ones judged (FLYD_STALE_CALLS=0 off),
 * every call checked against firstmate's open predicate, Flyd's runs settled when their task closed, and retired cards kept off.
 */
export function feedChecks(inbox: Pick<FirstmateInbox, "available" | "home" | "sendOwn">): Pick<ConstructorParameters<typeof ArtefactFeed>[0] & object, "overtaken" | "holds" | "settleRuns" | "retired"> {
  const retired = { retired: new RetiredCards() };
  if (!inbox.available()) return retired;
  return {
    ...retired,
    holds: new FirstmateHoldCheck({ home: inbox.home }),
    settleRuns: (entries) => {
      // Read while the task still has its metadata; FirstMate removes it at cleanup.
      rememberRunModels(entries, { home: inbox.home });
      return settleClosedRuns(entries);
    },
    ...(process.env.FLYD_CLOSE_OVERTAKEN !== "0" ? {
      overtaken: new OvertakenCalls({
        send: (note, requestId, task) => inbox.sendOwn(note, requestId, {
          outcome: `Close the overtaken call on ${task}`,
          doneWhen: ["the hold is closed, or reopened with what changed if it is still a real decision", "what you did is replied to this note"],
          contextRefs: [`task:${task}`],
          // The call's own run, when one of Flyd's handoffs raised it.
          ...(listDomainRuns().some((run) => run.id === task) ? { parentRequestId: task } : {}),
        }),
        // An old call the staff never closed is weighed against the repo and his project list (FLYD_STALE_CALLS=0 off).
        ...(process.env.FLYD_STALE_CALLS !== "0" ? { stale: new StaleCallJudge({ complete: async (prompt) => (await import("../lib/llm.js")).quickQuery(prompt, { json: true, source: "stale-call-judge" }) }) } : {}),
      }),
    } : {}),
  };
}

/**
 * The view's one feed, built from the options `flyd view` was started with (Flyd.app: `view --no-open --port <n>`):
 * whatever they are, it carries every safety check `feedChecks` builds.
 */
export function viewFeed(options: ViewOptions, inbox: Pick<FirstmateInbox, "available" | "home" | "sendOwn">, feed: Pick<ConstructorParameters<typeof ArtefactFeed>[0] & object, "voice" | "decideChanges" | "workers" | "cosRequests">): ArtefactFeed {
  return new ArtefactFeed({ home: inbox.home, ...feed, ...feedChecks(inbox) });
}

/** `flyd view`'s command line, as index.ts registers it: the wiring test parses Flyd.app's launch arguments through it. */
export function registerViewCommand(program: Command, run: (options: ViewOptions) => Promise<void> = runView): Command {
  return program
    .command("view")
    .description("Open a calm view of firstmate's conversation (your messages and its replies only), with a box to message firstmate")
    .option("--session <id>", "session to show (default: the most recently active, followed live)")
    .option("--project <dir>", "Claude Code project dir name under ~/.claude/projects, or an absolute path")
    .option("--port <n>", "loopback port (default 4818)", (value: string) => Number.parseInt(value, 10))
    .option("--no-open", "don't open the browser")
    .action((opts: ViewOptions) => run(opts));
}

/** `flyd view`: Flyd's own conversation, served on loopback. */
export async function runView(options: ViewOptions = {}): Promise<void> {
  const { acquireDesktopOwner } = await import("../mobile/owner.js");
  const { FLYD_DIR } = await import("../lib/config.js");
  const releaseOwner = acquireDesktopOwner(FLYD_DIR);
  try {
  if (options.port !== undefined && !(Number.isInteger(options.port) && options.port > 0 && options.port < 65536)) {
    throw new Error("--port must be an integer between 1 and 65535");
  }
  const complete: Complete = async (prompt) => (await import("../lib/llm.js")).quickQuery(prompt, { source: "commands/view" });
  const inbox = new FirstmateInbox();
  const resolveDecision = async (decisionId: string, taskId: string, answer: string, question?: string, options?: string[], update = false): Promise<void> => {
    const store = new IntelligenceEventStore({ path: join(FLYD_DIR, "intelligence.sqlite") });
    try {
      const decision = readExecutiveDecision(store, decisionId);
      // His own answer to a call Flyd settled for him by a standing rule takes that answer back and goes in its place.
      if (decision?.settled && decision.taskId === taskId && update) {
        if (decision.settled.takenBack) return;
        const message = `George takes back the answer Flyd gave for him by his standing rule ("${decision.settled.answer}") to: ${decision.settled.question}\n\nHis own answer: ${answer.trim()}`;
        const run = listDomainRuns().find((item) => item.id === taskId && item.transport.kind === "firstmate" && item.request.domain === "coding");
        if (run) {
          if (run.request.objectiveId) {
            await answerObjectiveRun(run, message);
          } else {
            const sent = await sendRunMessage({ run, kind: "decision", body: message, from: "flyd" });
            if (!sent.delivered) throw new Error("Flyd could not deliver that answer to the work");
          }
        } else {
          if (!inbox.available()) throw new Error("There is no connected coding employee to receive that answer");
          if (cosRequestsForView() === null) throw new Error("Flyd can't confirm who owns that work just now; your answer was not sent");
          await inbox.sendTaskNote(taskId, message);
        }
        takeBackSettledDecision(store, decisionId, answer);
        return;
      }
      if (!decision || decision.taskId !== taskId || decision.disposition !== "ask_george") throw new QuestionGone("That decision is no longer available");
      if (decision.resolution && !update) {
        if (decision.resolution.answer === answer.trim()) return;
        throw new QuestionGone("That decision already has George's answer");
      }
      const runs = listDomainRuns();
      // Objective work is answered through its objective even after its run settled: never as new work around it.
      const run = runs.find((item) => item.id === taskId && item.transport.kind === "firstmate"
        && item.request.domain === "coding" && (update || !isSettled(item.status) || Boolean(item.request.objectiveId)));
      // Without a reading of which requests the Chief of Staff owns, an answer cannot safely open work of its own.
      if (!run && cosRequestsForView() === null) throw new Error("Flyd can't confirm who owns that work just now; your answer was not sent");
      let evidenceRef: string;
      if (run) {
        const message = update ? `George's follow-up on his answer to: ${decision.question}\n\n${answer.trim()}` : `George's answer to: ${decision.question}\n\n${answer.trim()}`;
        if (run.request.objectiveId) {
          evidenceRef = await answerObjectiveRun(run, message);
        } else {
          const sent = await sendRunMessage({ run, kind: "decision", body: message, from: "flyd" });
          if (!sent.delivered) throw new Error("Flyd could not deliver that decision to the active work");
          const receipt = sent.run?.messages?.find((item) => item.kind === "decision" && item.body === message && item.deliveredAt);
          if (!receipt) throw new Error("Flyd could not verify delivery of that decision");
          evidenceRef = `domain-message:${receipt.id}`;
        }
      } else {
        if (!inbox.available()) throw new Error("There is no connected coding employee to receive that decision");
        // No run of his is open for it: his answer goes as a run of its own, his words as its original message.
        await inbox.sendOwn(`${update ? "George's follow-up on his answer to" : "George's answer to the recorded decision"} ${decision.question}:\n\n${answer.trim()}`, `flyd-decision-${decisionId}`, {
          outcome: `${update ? "Update the work from George's follow-up on" : "Act on George's answer to"}: ${decision.question}`.slice(0, 200),
          georgesWords: answer.trim(),
          doneWhen: ["George's answer is carried out on the work it decides", "what was done is replied to this note"],
          contextRefs: [`decision:${decisionId}`, `task:${taskId}`],
        });
        evidenceRef = `firstmate-note:flyd-decision-${decisionId}`;
      }
      if (!update) resolveExecutiveDecision(store, decisionId, answer, [evidenceRef]);
    } finally {
      store.close();
    }
  };
  const flydSource = new FlydConversationSource({ desk: flydDesk(), articlesDir: FLYD_DIR, resolveDecision: (id, task, answer, question, options) => resolveDecision(id, task, answer, question, options), followUpDecision: (id, task, answer) => resolveDecision(id, task, answer, undefined, undefined, true) });
  let source: ConversationSource = flydSource;
  let wantsInbox = false;
  let transcriptProjectDir: string | undefined;
  let transcript: ClaudeCodeTranscriptSource | undefined;
  if (options.project !== undefined || options.session !== undefined) {
    transcriptProjectDir = resolveProjectDir(options.project ?? FIRSTMATE_PROJECT_DIR);
    wantsInbox = options.project === undefined && inbox.available();
    const liveSession = wantsInbox ? new LiveStaffSession({ home: inbox.home }) : undefined;
    transcript = new ClaudeCodeTranscriptSource({
      projectDir: transcriptProjectDir,
      ...(wantsInbox ? { inbox, crew: new CrewProgress({ home: inbox.home }), commandRoots: { projectDir: inbox.home } } : {}),
      ...(liveSession ? { liveSession: () => liveSession.current() } : {}),
      ...(wantsInbox ? { desk: { desk: flydDesk(), complete, brief: (text, recent) => flydBrief(text, recent, complete) } } : {}),
    });
    source = transcript;
  }
  const sessions = await source.listSessions();
  if (sessions.length === 0 && transcriptProjectDir) throw new Error(`No Claude Code sessions in ${transcriptProjectDir}`);
  if (options.session && transcriptProjectDir && !sessions.some((session) => session.id === options.session)) {
    throw new Error(`No session ${options.session} in ${transcriptProjectDir}`);
  }

  // Plain-English summaries: OpenCode Go, then the configured fallback
  // exist; with neither, a long reply leads with Flyd's whole briefing of it
  // (engineering stubs out, a status card for several pieces of work, every sentence kept).
  const providers = defaultProviders({ anthropicKey: claudeApiKey(), opencodeKey: getKey("OPENCODE_API_KEY") });
  const summarizer = new ReplySummarizer({ providers, cacheFile: defaultSummaryCache() });
  // The plan's usage limits, from quota-axi when it can read them without prompting.
  const plan = new PlanUsageReader();
  plan.start();
  // Firstmate's answer to each note is told by Flyd, through Flyd's own model.
  const interpreter = new AnswerInterpreter({ complete, cacheFile: defaultInterpretationCache() });
  // The artefact says each piece of work in Flyd's own words, through Flyd's own model.
  // A call whose task the staff's record shows finished, answered or released leaves Needs you, and firstmate is told to close it.
  const decideChanges = async (changes: import("../intelligence/executive/firstmate-decision.js").FirstmateChange[]) => {
    const runs = listDomainRuns();
    // His recorded words, read once: the routine calls they settle are answered for him (FLYD_STANDING_RULES=0 off).
    const standing = process.env.FLYD_STANDING_RULES === "0" ? undefined : standingPreferences();
    const openCalls = [...new Set(changes.flatMap((change) => change.kind === "decision" && change.taskId ? [change.taskId] : []))];
    const prepared = changes.map((change) => {
      const run = change.taskId ? runs.find((item) => item.id === change.taskId) : undefined;
      // Flyd's or the Chief of Staff's own request: its internal hand-backs are decided and answered for it, never put to George.
      const flydOriginated = Boolean(run ? flydOriginatedRequest(run.request) : FLYD_ORIGINATED_TASK.test(`${change.label}\n${change.detail}\n${change.goalContext ?? ""}`));
      // A worker firstmate's record shows stopped on purpose, superseded or finished is no work to recover.
      const stopped = !run && change.taskId && change.kind === "fleet_state" && ["unknown", "failed"].includes(change.state) ? inbox.taskStopped(change.taskId) : [];
      // An old call firstmate still holds sits quietly in his list: Flyd words it, and never acts or sends a note on it.
      const authority = change.quiet ? [] : run ? authorityForStaffRun({
        runId: run.id,
        firstmate: run.transport.kind === "firstmate" && run.request.domain === "coding",
        active: flydOriginated ? !inbox.taskClosed(change.taskId ?? "") : isOpen(run.status),
        autonomy: autonomyLevel(),
        ...(change.kind === "decision" ? { standing } : {}),
      }) : change.taskId && change.kind === "fleet_state" && ["working", "paused", "unknown", "failed"].includes(change.state)
        ? authorityForStaffRun({ runId: change.taskId, firstmate: inbox.available(), active: stopped.length === 0 && !inbox.taskClosed(change.taskId), autonomy: autonomyLevel() })
        // A call firstmate holds with no run of Flyd's behind it: Flyd's own task is answered for it; another's only by his standing rules.
        : change.taskId && change.kind === "decision"
          ? authorityForStaffRun({ runId: change.taskId, firstmate: inbox.available(), active: !inbox.taskClosed(change.taskId), autonomy: autonomyLevel(), standing })
            .filter((grant) => flydOriginated || grant.grantId === STANDING_RULES_POLICY.id)
          : [];
      const sentToBoss = notesSentToBoss(run?.messages);
      return { ...change, ...(flydOriginated ? { flydOriginated: true } : {}), ...(stopped.length ? { stopped } : {}), ...(authority.length ? { authority } : {}), ...(sentToBoss.length ? { sentToBoss } : {}), ...(standing !== undefined && change.kind === "decision" ? { standing } : {}), ...(openCalls.length ? { openCalls } : {}), evidenceRefs: [...change.evidenceRefs, ...(run?.result?.evidence ?? [])] };
    });
    return processFirstmateChanges(prepared, {
      complete: async (prompt) => (await import("../lib/llm.js")).quickQuery(prompt, { json: true, source: "commands/view" }),
      jev: { ...(process.env.FLYD_JEV_MODEL ? { model: process.env.FLYD_JEV_MODEL } : {}) },
      executeInternalAction: async (action) => {
        const runs = listDomainRuns();
        // Objective work is coordinated by the Chief of Staff, never by a fresh staff note from here.
        if (runs.some((item) => item.id === action.target && item.request.objectiveId)) return { status: "unknown", evidenceRefs: [] };
        const run = runs.find((item) => item.id === action.target && item.transport.kind === "firstmate"
          && item.request.domain === "coding" && isOpen(item.status));
        if (!run) {
          const observedTask = prepared.find((change) => change.taskId === action.target && change.authority?.some((grant) => grant.grantId === action.grantId));
          if (!observedTask || !inbox.available()) return { status: "unknown", evidenceRefs: [] };
          // Work firstmate already archived as done (George may have closed it) is not chased back to life.
          if (inbox.taskClosed(action.target)) return { status: "verified", evidenceRefs: [`firstmate-task-closed:${action.target}`] };
          const coordination = action.grantId === STAFF_COORDINATION_POLICY.id;
          // Nor is work it stopped on purpose or superseded, and a gone worker is chased once per task lifecycle at most.
          const stopped = coordination ? inbox.taskStopped(action.target) : [];
          if (stopped.length) return { status: "verified", evidenceRefs: stopped };
          const { requestId, replayed } = await inbox.sendTaskNote(action.target, action.text, coordination ? inbox.taskLifecycle(action.target) : undefined);
          return replayed
            ? { status: "failed", evidenceRefs: [`${NOTE_ALREADY_SENT}${requestId}`] }
            : { status: "verified", evidenceRefs: [`firstmate-note:${requestId}`] };
        }
        return deliverBossNote(run, action);
      },
    });
  };
  const feed = viewFeed(options, inbox, {
    voice: new ArtefactVoice({ complete, cacheFile: defaultVoiceCache() }),
    decideChanges,
    // Working reads every worker Core's staff watch sees, not the snapshot's first twenty.
    workers: () => readStaffView()?.snapshot.workers ?? [],
    cosRequests: cosRequestsForView,
  });
  if (source !== flydSource) source = executiveConversationSource(source, decideChanges, resolveDecision);
  // His conversations by project: Flyd's own and firstmate's, read only.
  source = withThreads(source, flydSource, transcript);
  const server = new ConversationViewServer(source, { summarizer, interpreter, artefacts: artefactJudgeFromEnv(), semantic: semanticJudgeFromEnv(), importance: importanceJudgeFromEnv(), always: process.env.FLYD_SUMMARY_ALWAYS === "1" }, plan, { projects: () => readProjects() }, feed, new WeatherReader(), undefined, undefined, undefined, new MemoryReader(), undefined, new ActivityReader(), new WhatsAppPairing(), new MachinesBoard(), new WeekReader());
  const port = await listenNear(server, options.port ?? DEFAULT_VIEW_PORT, options.port !== undefined);
  const phone = startPhoneCompanion(FLYD_DIR);
  const url = `http://${VIEW_HOST}:${port}/${options.session ? `?session=${encodeURIComponent(options.session)}` : ""}`;
  console.log(`flyd view — ${source.assistantLabel} at ${url}`);
  console.log(source.canSend ? "Flyd answers what you type. Ctrl-C to stop." : "Read-only. Ctrl-C to stop.");
  console.log(providers.length
    ? `Summaries: ${providers.map((provider) => provider.name).join(", then ")} (reply text is sent to that provider; FLYD_VIEW_SUMMARIES=0 turns it off).`
    : process.env.FLYD_VIEW_SUMMARIES === "0"
      ? "Summaries: model summaries off (FLYD_VIEW_SUMMARIES=0); long replies lead with Flyd's whole briefing."
      : "Summaries: no CLAUDE_API_KEY, ANTHROPIC_API_KEY or XAI_API_KEY found; long replies lead with Flyd's whole briefing.");
  if (options.open !== false) openInBrowser(url);
  // A note left unread is not chased from here: each is a domain run, and the command layer and the staff watch
  // in Core look after it (a session launched for an unread note, one open chase for a run gone quiet).

  await new Promise<void>((resolve) => {
    let watchdog: NodeJS.Timeout | undefined;
    const stop = () => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      if (watchdog) clearInterval(watchdog);
      // A stray timer or child (a fleet read, a model call) must not keep a stopped
      // view alive and port-less, where Flyd.app's supervisor never sees it exit.
      setTimeout(() => process.exit(0), 5_000).unref();
      void Promise.allSettled([server.close(), phone.close()]).then(() => resolve());
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    // Started by Flyd.app: go away with it, even if it crashed without
    // stopping us.
    const parent = Number(process.env.FLYD_VIEW_PARENT_PID);
    if (Number.isInteger(parent) && parent > 1) {
      watchdog = setInterval(() => {
        try {
          process.kill(parent, 0);
        } catch {
          stop();
        }
      }, 2_000);
    }
  });
  } finally { releaseOwner(); }
}
