import { cosEnabled } from "../command/cos/enabled.js";
import { guardModelCall, isUsageLimitError, ModelBackoffActive, readModelBackoff, recordModelBackoff } from "./model-backoff.js";

// One background tick, shared by Core's 5-minute loop and launchd's
// `flyd agenda run-due`. Every job runs in isolation: one failing (a model's
// weekly limit, a bad file) never skips the jobs after it. While models are
// backed off after a usage limit, model-calling jobs wait instead of retrying.

export interface TickJob {
  name: string;
  /** Calls a model; skipped while the global model backoff is active. */
  usesModel: boolean;
  /** Returns a line worth logging, or nothing. */
  run(): Promise<string | void | null | undefined>;
}

export interface TickOptions {
  log?: (line: string) => void;
  now?: () => Date;
  backoffPath?: string;
}

export interface TickJobResult { name: string; status: "ok" | "failed" | "skipped"; detail?: string }

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runTickJobs(jobs: TickJob[], options: TickOptions = {}): Promise<TickJobResult[]> {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? (() => {});
  const results: TickJobResult[] = [];
  let announcedBackoff = false;
  for (const job of jobs) {
    if (job.usesModel) {
      const backoff = readModelBackoff(now(), options.backoffPath);
      if (backoff) {
        if (!announcedBackoff) log(`models backed off until ${backoff.until}: model jobs wait`);
        announcedBackoff = true;
        results.push({ name: job.name, status: "skipped", detail: "model backoff" });
        continue;
      }
    }
    try {
      const line = await job.run();
      if (line) log(`${job.name}: ${line}`);
      results.push({ name: job.name, status: "ok", ...(line ? { detail: line } : {}) });
    } catch (error) {
      if (error instanceof ModelBackoffActive) {
        results.push({ name: job.name, status: "skipped", detail: "model backoff" });
        continue;
      }
      if (isUsageLimitError(error) && !readModelBackoff(now(), options.backoffPath)) {
        const backoff = recordModelBackoff(error, now(), options.backoffPath);
        log(`usage limit hit; models backed off until ${backoff.until}`);
      }
      log(`${job.name} failed: ${message(error)}`);
      results.push({ name: job.name, status: "failed", detail: message(error) });
    }
  }
  return results;
}

/** The spend/usage source a tick job's model calls are recorded under, one per job. */
export function agendaTickSource(job: string): string {
  return `runtime/agenda-tick:${job}`;
}

/** The real tick's jobs, in order. */
export async function defaultTickJobs(options: { now?: () => Date; backoffPath?: string } = {}): Promise<TickJob[]> {
  const [{ query }, { notifyMac, notifyMacOutcome }] = await Promise.all([import("../lib/llm.js"), import("./agenda.js")]);
  const guard = { ...(options.now ? { now: options.now } : {}), ...(options.backoffPath ? { path: options.backoffPath } : {}) };
  // Each job's calls carry its own source, so its usage can be told apart from the others'.
  const completeFor = (job: string) => guardModelCall((prompt: string) => query(prompt, undefined, undefined, undefined, undefined, { json: true, source: agendaTickSource(job) }), guard);
  const proseFor = (job: string) => guardModelCall((prompt: string) => query(prompt, undefined, undefined, undefined, undefined, { source: agendaTickSource(job) }), guard);
  return [
    {
      // A read-only Claude Code audit, once a week; it calls no Flyd model.
      name: "weekly-audit",
      usesModel: false,
      run: async () => (await import("./weekly-audit.js")).startWeeklyAuditIfDue(),
    },
    {
      // Ambient personal care: local source-consent checks, sourced references
      // and metadata-only meeting preparation. No notifications or model calls.
      name: "proactive-care", usesModel: false,
      run: async () => {
        // Its meeting notes need a calendar he does not use: off unless FLYD_CALENDAR=1 (runtime/noticed.ts).
        if (!(await import("./noticed.js")).calendarOn()) return;
        const { runProactiveCare } = await import("./proactive-care.js");
        const result = await runProactiveCare({ ...(options.now ? { now: options.now } : {}) });
        return result.meetings || result.inspiration || result.commitments
          ? `Prepared ${result.meetings} meeting notes, ${result.inspiration} visual reference cards and ${result.commitments} due commitment cards`
          : undefined;
      },
    },
    {
      // Google Calendar is separately authorized; one source-owned attempt appears in Flyd chat even on failure.
      name: "google-meeting-prep", usesModel: false,
      run: async () => {
        if (!(await import("./noticed.js")).calendarOn()) return;
        const { runGoogleMeetingPrep } = await import("./meeting-prep.js");
        const result = await runGoogleMeetingPrep({ ...(options.now ? { now: options.now() } : {}) });
        return result.started || result.updated || result.blocked
          ? "Google meeting prep: " + result.started + " started, " + result.updated + " updated, " + result.blocked + " blocked (see Flyd chat)"
          : undefined;
      },
    },
    {
      // George's own scheduled tasks: they have their own retry/failure handling and
      // the chat failover chain, so they are not held back by the background backoff.
      name: "agenda", usesModel: false,
      run: async () => {
        const [{ runDueAgenda }, { runAgendaTask }] = await Promise.all([import("./agenda.js"), import("./agenda-runner.js")]);
        const result = await runDueAgenda({ runTask: runAgendaTask });
        const lines = result.ran.map((ran) => `${ran.status} ${ran.id} ${ran.task}`);
        if (result.skipped) lines.unshift("another agenda run is in progress");
        return lines.join("\n");
      },
    },
    {
      // The watch: model-free senses over his team, repos' CI, the trading PC and scheduled jobs; one judgement only
      // when something changed, and what it says reaches him with the Flyd app closed (watch/tick.ts).
      name: "watch", usesModel: false,
      run: async () => {
        const [{ runWatch }, { chatModelChain }] = await Promise.all([import("../watch/tick.js"), import("../lib/config.js")]);
        const complete = guardModelCall((prompt: string) => query(prompt, undefined, undefined, undefined, undefined, { json: true, chain: chatModelChain(), source: agendaTickSource("watch") }), guard);
        const result = await runWatch({ complete, ...(options.now ? { now: options.now } : {}) });
        if (!result) return;
        const parts = [
          result.said ? `said: ${result.said.replace(/\s+/g, " ").slice(0, 160)} (${result.confirmed ?? "not yet shown"})` : "",
          result.looked ? `looked (${result.looked})` : "",
          result.changed || result.closed ? `${result.changed} changed, ${result.closed} closed, ${result.open} open` : "",
          result.unknown.length ? `unreadable: ${result.unknown.map((item) => item.sense).join(", ")}` : "",
        ].filter(Boolean);
        return parts.join("; ") || undefined;
      },
    },
    {
      // Flyd writes to George first when something is worth saying: one message in the chat, with a nudge on
      // the Mac only when that conversation is not open. A model is called at most twice a day, for the follow-up.
      name: "noticed", usesModel: false,
      run: async () => {
        const [{ runNoticed }, { windowOpen }, { deliverNotification, macAppListening }, { macSystemNotify }] = await Promise.all([
          import("./noticed.js"), import("../conversation-view/window-presence.js"), import("./agenda.js"), import("../watch/reach.js"),
        ]);
        const post = await runNoticed({
          complete: completeFor("noticed"), ...(options.now ? { now: options.now } : {}),
          // With the conversation open he is looking at it. Otherwise only a closed app is worth another go: a line held back for its words stays held.
          // With the Flyd app closed, the Mac's own notification centre shows it.
          nudge: async (line, said) => Boolean(said.session && windowOpen(said.session)) || await deliverNotification("Flyd", line, "deliverable", undefined, { fallback: macSystemNotify }) !== "undelivered",
          listening: macAppListening,
        });
        return post ? `said one thing (${post.kind})` : undefined;
      },
    },
    {
      // Accepted user-scheduled responsibility review: no model at idle and
      // no new scheduler. A deterministic objective is emitted once when due.
      name: "entourage-checkpoints", usesModel: false,
      run: async () => {
        const { runDueEntourageCheckpoints } = await import("../command/entourage/checkpoints.js");
        const result = runDueEntourageCheckpoints(options.now?.() ?? new Date());
        return result.launched ? "Opened " + result.launched + " accepted read-only CoS checkpoints" : undefined;
      },
    },
    {
      // Each lead's round over its accepted remit. Model-free unless a watched signal
      // changed; the judge call is metered under this job's own source.
      name: "entourage-rounds", usesModel: false,
      run: async () => {
        const { runEntourageRounds } = await import("../command/entourage/rounds.js");
        const result = await runEntourageRounds({ judge: completeFor("entourage-rounds"), ...(options.now ? { now: options.now } : {}) });
        return result.judged || result.acted || result.told
          ? `Rounds: ${result.evaluated} evaluated, ${result.judged} judged, ${result.acted} opened work, ${result.told} told George`
          : undefined;
      },
    },
    {
      name: "council", usesModel: true,
      run: async () => {
        if (process.env.FLYD_COUNCIL === "0") return;
        const { runCouncilPass } = await import("../council/council.js");
        const council = await runCouncilPass({ complete: completeFor("council"), notify: notifyMacOutcome });
        if (council.skipped) return;
        return `${council.librarian?.turns ?? 0} turns, ${council.librarian?.captures ?? 0} captures, ${council.advisories.length} advisories`;
      },
    },
    {
      name: "knowledge", usesModel: false,
      run: async () => {
        const { runKnowledgeMaintenance } = await import("../cognition/curator/knowledge-maintenance.js");
        const count = await runKnowledgeMaintenance();
        const { expireStaleProposals } = await import("../work-intelligence/skillify/proposal-store.js");
        expireStaleProposals(); // Also retracts source-erased generated procedure blocks.
        return count ? `${count} source rechecks ready` : undefined;
      },
    },
    {
      name: "crew", usesModel: false,
      run: async () => {
        const [{ superviseCrew }, { notifyMacOutcome }] = await Promise.all([import("../crew/crew.js"), import("./agenda.js")]);
        // Crew counts a task notified only when the Mac took its notice.
        return (await superviseCrew({ notify: notifyMacOutcome })).map((task) => `${task.id} ${task.status}`).join("; ");
      },
    },
    {
      // Learn George's taste from his own turns in his Claude Code sessions (council/taste.ts).
      name: "taste", usesModel: true,
      run: async () => {
        const { learnTaste } = await import("../council/taste.js");
        await learnTaste({ complete: completeFor("taste") });
      },
    },
    {
      // …and carry it to every agent as skills (council/taste-skills.ts).
      name: "taste-skills", usesModel: false,
      run: async () => {
        const { syncTasteSkills } = await import("../council/taste-skills.js");
        syncTasteSkills();
      },
    },
    {
      name: "investigator", usesModel: true,
      run: async () => {
        const [{ investigate }, { runPersonalTool }] = await Promise.all([import("../council/investigator.js"), import("./personal-tools.js")]);
        const learned = await investigate({
          complete: completeFor("investigator"),
          calendar: (from, days) => runPersonalTool("calendar_events", { from, days }, { background: true }),
          reminders: () => runPersonalTool("reminders", { action: "list" }, { background: true }),
          recall: (text) => runPersonalTool("recall", { query: text }),
          otherAssistants: async () => {
            const { readFileSync } = await import("node:fs");
            const { homedir } = await import("node:os");
            const files = [".hermes/memories/USER.md", ".hermes/memories/MEMORY.md", ".openclaw/workspace/USER.md", ".openclaw/workspace/MEMORY.md"];
            return files.map((file) => { try { return readFileSync(`${homedir()}/${file}`, "utf8"); } catch { return ""; } }).join("\n\n");
          },
        });
        return learned.status === "not_due" ? undefined : learned.status;
      },
    },
    {
      name: "backfill", usesModel: true,
      run: async () => {
        const { backfillArchive } = await import("../council/investigator.js");
        await backfillArchive({ complete: completeFor("backfill") });
      },
    },
    {
      // Read back what George was shown against the chief-of-staff standard; shortfalls feed the improver.
      name: "self-review", usesModel: false,
      run: async () => {
        const { runReplyReview } = await import("../council/reply-review.js");
        const review = await runReplyReview();
        return review.reviewed || review.status !== "reviewed" ? `${review.status}, ${review.reviewed} reviewed, ${review.shortfalls} short` : undefined;
      },
    },
    {
      // Daily consolidation of experience traces into candidate insights; analysis only.
      name: "dream", usesModel: false,
      run: async () => {
        const { runDreamCycle } = await import("../intelligence/dream/cycle.js");
        await runDreamCycle();
      },
    },
    {
      name: "self-improve", usesModel: true,
      run: async () => {
        const { runSelfImprovement } = await import("../crew/self-improve.js");
        const improved = await runSelfImprovement({ complete: completeFor("self-improve"), notify: notifyMac });
        return improved.status === "not_due" ? undefined : improved.status;
      },
    },
    {
      name: "scout", usesModel: true,
      run: async () => {
        const [{ scoutTick, editionActivityRecord }, { recordActivity }] = await Promise.all([
          import("../council/scout.js"), import("../conversation-view/activity.js"),
        ]);
        const log = await scoutTick({ complete: completeFor("scout"), notify: notifyMac, record: (edition) => recordActivity(editionActivityRecord(edition)) });
        return log.join("; ");
      },
    },
    {
      // Retention is a source obligation even while initiative is disabled.
      // Run inside the existing Core agenda, never as an extra daemon. Expired
      // mandate/research parents also retract linked CoS report payloads.
      name: "initiative-retention", usesModel: false,
      run: async () => {
        const [{ existsSync }, { IntelligenceEventStore, defaultIntelligenceDbPath }] = await Promise.all([
          import("node:fs"), import("../intelligence/event-store.js"),
        ]);
        const path = defaultIntelligenceDbPath();
        if (!existsSync(path)) return;
        const cutoff = new Date((options.now?.() ?? new Date()).getTime() - 30 * 86_400_000);
        const store = new IntelligenceEventStore({ path });
        let retained: string | undefined;
        try {
          const expired = [
            "initiative.curated", "initiative.mandate",
            "initiative.public-research", "initiative.public-synthesis",
          ].reduce((count, id) => count + store.purgeSourceBefore(id, cutoff), 0);
          const { reconcileInitiativeObjectives } = await import("./initiative/follow-through.js");
          const scrubbed = reconcileInitiativeObjectives({
            store, ...(options.now ? { now: options.now } : {}),
          });
          if (expired || scrubbed) retained = `Expired ${expired} old initiative records; scrubbed ${scrubbed} invalid CoS objective copies`;
        } finally { store.close(); }
        // After this pass's own connection is closed: the sweep ends by compacting the database file.
        const { sweepErasures, describeSweep } = await import("../intelligence/erasure-sweep.js");
        return [retained, describeSweep(await sweepErasures())].filter(Boolean).join("; ") || undefined;
      },
    },
    {
      // Self-started curiosity over already curated, local operational sources.
      // No model calls, external effects or new scheduler. Shadow until
      // explicitly enabled; candidates and decisions live on the event spine.
      name: "initiative", usesModel: false,
      run: async () => {
        if (process.env.FLYD_INITIATIVE === "0" || process.env.FLYD_INITIATIVE === "off") return;
        const { runInitiativeCycle } = await import("./initiative/cycle.js");
        const result = await runInitiativeCycle({ ...(options.now ? { now: options.now } : {}) });
        return result.triaged || result.published
          ? `Triaged ${result.triaged} grounded questions; ${result.published} quiet insight cards`
          : undefined;
      },
    },
    {
      // Separate, opt-in public evidence pass. Uses the SAME agenda clock,
      // never a second daemon, and never sends private project context.
      name: "initiative-research", usesModel: false,
      run: async () => {
        if (process.env.FLYD_INITIATIVE === "0" || process.env.FLYD_INITIATIVE === "off"
          || process.env.FLYD_INITIATIVE_RESEARCH === "0") return;
        const { runInitiativeResearchCycle } = await import("./initiative/research-cycle.js");
        const result = await runInitiativeResearchCycle({ ...(options.now ? { now: options.now } : {}) });
        return result.attempted
          ? `Checked ${result.attempted} public initiative references; ${result.confirmed} independently corroborated`
          : undefined;
      },
    },
    {
      // A separate explicit, project-scoped accepted mandate is required
      // before a source-confirmed finding may become a CoS work receipt.
      name: "initiative-follow-through", usesModel: false,
      run: async () => {
        if (!cosEnabled() || process.env.FLYD_INITIATIVE === "off"
          || process.env.FLYD_INITIATIVE === "0") return;
        const { runInitiativeFollowThrough } = await import("./initiative/follow-through.js");
        const result = await runInitiativeFollowThrough({ ...(options.now ? { now: options.now } : {}) });
        return result.reported ? `Completed ${result.reported} accepted read-only research follow-ups` : undefined;
      },
    },
    {
      // Have the morning ready before George is up (council/morning.ts).
      name: "morning", usesModel: true,
      run: async () => {
        const [{ prepareMorning }, { composeMorning }, { museGreeting }, { readUserProfile }, scout, { localDay }] = await Promise.all([
          import("../council/morning.js"), import("./session-briefing.js"), import("../council/greeting.js"),
          import("../lib/user-profile.js"), import("../council/scout.js"), import("../council/memory-store.js"),
        ]);
        await prepareMorning({
          briefing: (now) => composeMorning({ now: () => now, peek: true, background: true }),
          compose: (briefing, now) => museGreeting({ briefing, now, profile: (() => { try { return readUserProfile(); } catch { return null; } })() }, proseFor("morning")),
          newsReady: (now) => scout.latestEdition()?.date === localDay(now),
        });
      },
    },
    {
      // Bounded research discovery happens *after* the morning brief; no cold research delays it.
      name: "scout-discovery", usesModel: true,
      run: async () => {
        const [{ scoutDir }, discovery] = await Promise.all([
          import("../council/scout.js"), import("../council/scout-discovery.js"),
        ]);
        const dir = scoutDir();
        const now = options.now?.() ?? new Date();
        if (!discovery.discoveryDue(dir, now)) return;
        const run = await discovery.refreshDiscovery(dir, now);
        return run ? `discovery ${run.outcome} on ${run.domain} (${run.nominations.length} nominations)` : undefined;
      },
    },
  ];
}

/** One full background tick (Core loop and launchd runner). */
export async function runAgendaTick(options: TickOptions = {}): Promise<TickJobResult[]> {
  const jobs = await defaultTickJobs({ ...(options.now ? { now: options.now } : {}), ...(options.backoffPath ? { backoffPath: options.backoffPath } : {}) });
  return runTickJobs(jobs, options);
}
