#!/usr/bin/env node
import { Command } from "commander";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import { runSetup } from "./commands/setup.js";
import { runCapture } from "./commands/capture.js";
import { runAsk } from "./commands/ask.js";
import { runSearch } from "./commands/search.js";
import { runCompileContext } from "./commands/compile-context.js";
import { runDedup } from "./commands/dedup.js";
import { runGraph } from "./commands/graph.js";
import { runConsolidate } from "./commands/consolidate.js";
import { runReview } from "./commands/review.js";
import { runQuiz } from "./commands/quiz.js";
import { runCheck } from "./commands/check.js";
import { runEpisodes } from "./commands/episodes.js";
import { runCorrect } from "./commands/correct.js";
import { runSkillify } from "./commands/skillify.js";
import { runJobsCommand } from "./commands/jobs.js";
import { runDaemon, stopDaemon, daemonStatus, runBackfill } from "./commands/daemon.js";
import { runAttention } from "./commands/attention.js";
import { runGoal, runGoalList, runGoalUpdate, runTension } from "./commands/tension.js";
import { runCuriosity } from "./commands/curiosity.js";
import { runDistill } from "./commands/distill.js";
import { runInterests } from "./commands/interests.js";
import { runResearch } from "./commands/research.js";
import { runOptimizeSkill } from "./commands/optimize-skill.js";
import { runPlan } from "./commands/plan.js";
import { runWork } from "./commands/work.js";
import { runWorkStatus } from "./commands/tasks.js";
import { runCompound } from "./commands/compound.js";
import { runWikiInit } from "./commands/wiki.js";
import { runIngest } from "./commands/ingest.js";
import { runLearning } from "./commands/learning.js";
import { runTransitions } from "./commands/transitions.js";
import { runDashboard, acceptSuggestion, dismissSuggestion, getActiveSuggestions, generateSuggestions } from "./commands/dashboard.js";
import { runAgent, runCode } from "./commands/code.js";
import { runFix } from "./commands/fix.js";
import { registerViewCommand } from "./commands/view.js";
import {
  runTaskComplete,
  runTaskAcceptance,
  runTaskAcceptanceReview,
  runTaskAcceptanceVerification,
  runTaskControl,
  runTaskEscape,
  runTaskList,
  runTaskMetrics,
  runTaskStatus,
  runTaskWorkers,
} from "./commands/task.js";
import {
  runReposList,
  runReposAdd,
  runReposRemove,
  runReposRefresh,
  runDoctorRepos,
  runReposPrepare,
  runReposReconcile,
} from "./commands/repos.js";
import {
  runTasksList,
  runTasksAdd,
  runTasksDone,
  runTasksBlock,
  runTasksCancel,
  runTasksDelete,
  runTasksSync,
  runTasksAll,
} from "./commands/tasks.js";
import { closeStore } from "./lib/qmd.js";
import { closeDb } from "./work/database.js";

const program = new Command();

program
  .name("flyd")
  .description("flyd — your continuous personal coding agent")
  .version("0.1.0");

program
  .command("setup")
  .description("Show setup status — API key configuration")
  .action(() => runSetup());

program
  .argument("[text]", "capture text to raw store (no args — personal agent)")
  .action(async (text?: string) => {
    if (!text) {
      await runAgent();
      return;
    }
    // A lone lowercase word (quoted or not) is treated as a mistyped command,
    // not a note. Notes need more than one word, or a capital or other character.
    if (/^[a-z][a-z0-9-]*$/.test(text)) {
      throw new Error(`unknown command "${text}". Run \`flyd --help\` to see the commands. To save a note, quote a sentence: flyd "your note text".`);
    }
    await runCapture(text);
  });

program
  .command("improve")
  .description("Flyd improving Flyd, human-gated: status | evidence | run (dispatches one verified fix to the crew; lands only with your word)")
  .argument("[action]", "status, evidence, run")
  .action(async (action: string | undefined) => {
    const { runImproveCommand } = await import("./commands/improve.js");
    await runImproveCommand(action);
  });

program
  .command("intelligence")
  .description("Inspect recorded interventions and independent outcome evidence (read-only)")
  .argument("[action]", "outcomes")
  .option("--json", "machine-readable counts without private source text")
  .option("--enable-review-learning", "explicitly allow aggregated negative outcome ratings into human-gated self-improvement")
  .option("--disable-review-learning", "stop passing outcome ratings to self-improvement")
  .action(async (action: string | undefined, options: { json?: boolean; enableReviewLearning?: boolean; disableReviewLearning?: boolean }) => {
    if (action && action !== "outcomes") throw new Error("flyd intelligence outcomes [--json|--enable-review-learning|--disable-review-learning]");
    if (options.enableReviewLearning && options.disableReviewLearning) throw new Error("choose one learning control");
    if (options.enableReviewLearning || options.disableReviewLearning) {
      const { SourceContractRegistry, OUTCOME_REVIEW_LEARNING_CONTRACT } = await import("./intelligence/sensors/source-contracts.js");
      const registry = new SourceContractRegistry();
      registry.register(OUTCOME_REVIEW_LEARNING_CONTRACT);
      registry.setStatus(OUTCOME_REVIEW_LEARNING_CONTRACT.sourceId, options.enableReviewLearning ? "enabled" : "disabled");
      process.stdout.write(options.enableReviewLearning
        ? "Outcome review learning enabled: only clusters of at least 3 explicit negative ratings on independently verified results can inform human-gated improvements.\n"
        : "Outcome review learning disabled: ratings remain local feedback and will not enter improvement prompts.\n");
      return;
    }
    // No mutation, notification or model request. Missing verification stays unknown.
      const [{ IntelligenceEventStore }, { verifiedLoopFromStore, summarizeVerifiedLoop }] = await Promise.all([
        import("./intelligence/event-store.js"), import("./intelligence/outcomes/verified-loop.js"),
      ]);
      const store = new IntelligenceEventStore();
      try {
        const items = verifiedLoopFromStore(store);
        const summary = summarizeVerifiedLoop(items);
        if (options.json) {
          process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
        } else {
          process.stdout.write([
            "Recorded interventions: " + summary.interventions,
            "Independently verified effects: " + summary.verifiedEffects,
            "Explicit failures: " + summary.failedEffects,
            "Pending / unknown effects: " + summary.pendingEffects + " / " + summary.unknownEffects,
            "Confirmed notification deliveries: " + summary.delivered,
            "Unconfirmed delivery attempts: " + summary.pendingDelivery,
            "Impact still unknown: " + summary.unknownImpact,
            "Explicit useful / not useful ratings: " + summary.helpfulReviews + " / " + summary.notHelpfulReviews,
            "Effect verification coverage: " + summary.verificationCoverage.known + "/" + summary.verificationCoverage.eligible,
            "Delivery is not proof of effect or personal impact.",
          ].join("\n") + "\n");
        }
      } finally {
        store.close();
      }
  });

program
  .command("scorecard")
  .description("How Flyd is living up to its chief-of-staff standard: reads back what you were shown since last time, then a short scorecard")
  .option("--days <n>", "how far back the scorecard looks", "7")
  .action(async (options: { days: string }) => {
    const { runReplyReview, scorecard } = await import("./council/reply-review.js");
    await runReplyReview();
    process.stdout.write(scorecard({ days: Math.max(1, Number(options.days) || 7) }));
  });

program
  .command("skills")
  .description("Flyd's how-to skills, loaded into a chat turn when it fits: list | import <name> (from ~/.claude/skills or ~/.config/opencode/skills)")
  .argument("[action]", "list or import")
  .argument("[name]", "skill to import")
  .action(async (action: string | undefined, name: string | undefined) => {
    const skills = await import("./runtime/skills.js");
    skills.seedSkills();
    if (action === "import") {
      if (!name) throw new Error("flyd skills import <name>");
      const skill = skills.importSkill(name);
      process.stdout.write(`Imported ${skill.name} into ${skill.path}\n`);
      return;
    }
    process.stdout.write(`${skills.describeSkills()}\n\nEdit or add skills in ${skills.skillsHome()}\n`);
  });

program
  .command("crew")
  .description("Flyd's coding crew (Claude Code crewmates in worktrees): list | dispatch <outcome> [--done <point>]… | show <id> | supervise | land <id> | discard <id> | prune [--days N]")
  .argument("[action]", "list, dispatch, show, supervise, land, discard, prune")
  .argument("[args...]", "outcome text or task id")
  .allowUnknownOption()
  .action(async (action: string | undefined, args: string[] = []) => {
    const { runCrewCommand } = await import("./commands/crew.js");
    await runCrewCommand(action, args);
  });

program
  .command("scout")
  .description("Flyd's Scout — curated news: show | run | watch | evolve | discover | status | more N | less N | sources | taste")
  .argument("[action]", "show, run, watch, evolve, more, less, sources, taste")
  .argument("[args...]", "item number for more/less")
  .action(async (action: string | undefined, args: string[] = []) => {
    const { runScoutCommand } = await import("./commands/scout.js");
    await runScoutCommand(action, args);
  });

program
  .command("council")
  .description("Flyd's council — Librarian (curator), Critic, Strategist, Muse: status | run [--all] | advisories | reprocess [identity|journal|captures|all] | sources | allow|disallow <reminders|other-assistants>")
  .argument("[action]", "status, run, advisories, reprocess, sources, allow, disallow")
  .argument("[stage]", "reprocess: identity (CV, profiles, other assistants), journal, captures, or all; allow/disallow: reminders or other-assistants")
  .option("--all", "run: work through the whole backlog")
  .action(async (action: string | undefined, stage: string | undefined, opts: { all?: boolean }) => {
    const { runCouncilCommand } = await import("./commands/council.js");
    await runCouncilCommand(action, { ...opts, ...(stage ? { stage } : {}) });
  });

program
  .command("agenda")
  .description("Flyd's proactive agenda: list | add | cancel <id> | renew <id> | inbox | run-due | install | uninstall")
  .argument("[action]", "list, add, cancel, renew, inbox, run-due, install, uninstall")
  .argument("[args...]", "task text (add) or id (cancel, renew)")
  .option("--at <when>", "local YYYY-MM-DD HH:MM (add)")
  .option("--repeat <repeat>", "none, hourly, daily, weekdays, weekly (add)")
  .option("--until <date>", "local YYYY-MM-DD [HH:MM]: last day a repeating item runs (add)")
  .option("--command <name>", "deterministic built-in runner instead of a model turn: polybot (add)")
  .action(async (action: string | undefined, args: string[] = [], opts: { at?: string; repeat?: string; until?: string; command?: string }) => {
    const { runAgendaCommand } = await import("./commands/agenda.js");
    await runAgendaCommand(action, args, opts);
  });

program
  .command("watch")
  .description("What Flyd keeps watch over (team, repos' CI, trading PC, scheduled jobs, his own words): status | preview | run")
  .argument("[action]", "status, preview (read and judge, say nothing), run")
  .option("--no-model", "preview: judge with the fixed template only")
  .option("--json", "machine-readable output")
  .action(async (action: string | undefined, opts: { model?: boolean; json?: boolean }) => {
    const { runWatchCommand } = await import("./commands/watch.js");
    await runWatchCommand(action, opts);
  });

program
  .command("polybot")
  .description("Read-only Polybot trading report from the PC: wallet cash, 1h/24h change, settled fills, open positions, liveness")
  .argument("[action]", "report")
  .action(async (action?: string) => {
    const { runPolybotCommand } = await import("./commands/polybot.js");
    await runPolybotCommand(action);
  });

program
  .command("people")
  .description("Who Flyd can name from your memory, profile, projects and signed letters; refreshes a local letter index.")
  .argument("[name]", "a person's name")
  .action(async (name?: string) => {
    const { runPeopleCommand } = await import("./commands/people.js");
    await runPeopleCommand(name);
  });

program
  .command("care")
  .description("Proactive personal care: status | enable | disable | pause | run (Calendar metadata opt-in)")
  .argument("[action]", "status, enable, disable, pause, run")
  .action(async (action?: string) => {
    const { runCareCommand } = await import("./commands/care.js");
    await runCareCommand(action);
  });

program
  .command("initiative")
  .description("Self-initiated intelligence, public research, read-only project mandates, and revocation")
  .argument("[action]", "initiative control action")
  .argument("[projectId]", "project id or candidate id for review")
  .argument("[verdict]", "explicit review: helpful or not_helpful")
  .action(async (action?: string, projectId?: string, verdict?: string) => {
    const { runInitiativeCommand } = await import("./commands/initiative.js");
    await runInitiativeCommand(action, projectId, verdict);
  });

program
  .command("profile")
  .description("Show George's editable profile (USER.md); `flyd profile edit` opens it, `flyd profile bootstrap` drafts it from memory")
  .argument("[action]", "edit or bootstrap")
  .action(async (action?: string) => {
    const { runProfile } = await import("./commands/profile.js");
    await runProfile(action);
  });

program
  .command("taste")
  .description("What Flyd has learned about George's taste (TASTE.md): show | for <project|path> (rules for an agent to follow) | learn [--days N] | curate (Librarian folds near-duplicates, promotes, moves one project's rules to it, retires generic rules) | skills (compile TASTE.md into the skills agents load for UI work) | edit")
  .argument("[action]", "show, for, learn, curate, skills or edit")
  .argument("[args...]", "project or path for `for`; --days N for `learn`")
  .allowUnknownOption()
  .action(async (action?: string, args?: string[]) => {
    const { runTaste } = await import("./commands/taste.js");
    await runTaste(action, args ?? []);
  });

program
  .command("code")
  .description("Start or resume the continuity coding harness")
  .argument("[outcome]", "intended coding outcome")
  .action((outcome?: string) => runCode(outcome));

program
  .command("fix")
  .description("Repair the most recent Flyd response and add it to the regression corpus")
  .argument("[feedback...]", "what was wrong with the preceding response")
  .action((feedback: string[] = []) => runFix(feedback.join(" ")));

registerViewCommand(program);

program
  .command("dashboard")
  .description("Open the legacy suggestion dashboard")
  .action(async () => {
    generateSuggestions();
    await runDashboard();
  });

const task = program
  .command("task")
  .description("Inspect durable coding task state");

task
  .command("list")
  .description("List coding tasks for the current repository")
  .action(() => runTaskList());

task
  .command("status")
  .description("Show the current task and worker re-entry point")
  .argument("[task-key]", "exact Flyd task key")
  .action((taskKey?: string) => runTaskStatus(taskKey));

task
  .command("resume")
  .description("Resume the current repository task")
  .action(() => runCode());

task
  .command("metrics")
  .description("Show continuity and agent-control evidence for this repository")
  .action(() => runTaskMetrics());

const acceptance = task
  .command("acceptance")
  .description("Report the persisted Release 1 acceptance gate")
  .action(() => runTaskAcceptance());

acceptance
  .command("review <kind> <result> <note>")
  .description("Record a sampled memory or recommendation-rationale review")
  .action((kind: string, result: string, note: string) => {
    if (kind !== "memory" && kind !== "rationale") {
      throw new Error("Review kind must be memory or rationale");
    }
    if (result !== "passed" && result !== "failed") {
      throw new Error("Review result must be passed or failed");
    }
    return runTaskAcceptanceReview(kind, result, note);
  });

acceptance
  .command("verify")
  .description("Run and persist the automated Release 1 acceptance suite")
  .action(() => runTaskAcceptanceVerification());

task
  .command("workers")
  .description("List worker assignments and control identities")
  .action(() => runTaskWorkers());

task
  .command("stop <worker-key>")
  .description("Stop a live worker inside the current task grant")
  .action((workerKey: string) => runTaskControl("stop", workerKey));

task
  .command("retry <worker-key>")
  .description("Queue a failed or interrupted assignment for retry")
  .action((workerKey: string) => runTaskControl("retry", workerKey));

task
  .command("redirect <worker-key> <instruction>")
  .description("Stop a worker and revise its assignment with focused instructions")
  .action((workerKey: string, instruction: string) => runTaskControl("redirect", workerKey, instruction));

task
  .command("replace <worker-key>")
  .description("Stop a worker and route its assignment to another adapter")
  .action((workerKey: string) => runTaskControl("replace", workerKey));

task
  .command("complete")
  .description("Record a separately verified task outcome")
  .action(() => runTaskComplete());

task
  .command("escape")
  .description("Record that work continued in another coding tool")
  .argument("[reason]", "why Flyd was not used")
  .action((reason?: string) => runTaskEscape(reason));

program
  .command("ask <question>")
  .description("Ask Flyd using immediate memory, answered by the chat model chain")
  .option("--model <model>", "Use exactly this model (default: the chat chain with failover)")
  .option("--deep", "Use slower semantic expansion and reranking")
  .option("--librarian", "Run librarian evidence evaluation before synthesis")
  .action((question: string, opts: { deep?: boolean; model?: string; librarian?: boolean }) =>
    runAsk(question, opts.model, opts)
  );

program
  .command("search <query>")
  .description("Search immediate raw and wiki memory")
  .option("--deep", "Use slower semantic expansion and reranking")
  .action((query: string, opts: { deep?: boolean }) => runSearch(query, opts));

program
  .command("compile-context")
  .description("Compile governed wiki into context bundles")
  .action(() => runCompileContext());

const graph = program
  .command("graph")
  .description("Query the knowledge graph extracted from wiki links")
  .option("--rebuild", "Rebuild graph from current wiki")
  .option("--stats", "Show detailed graph statistics")
  .option("--query <path>", "Query graph from a specific wiki path (e.g. wiki/skills/react)")
  .option("--rel-type <type>", "Filter edges by relationship type")
  .option("--to-path <path>", "Target node path for edge query")
  .action((opts: { rebuild?: boolean; stats?: boolean; query?: string; relType?: string; toPath?: string }) => runGraph(opts));

graph
  .command("rebuild")
  .description("Rebuild graph from current wiki")
  .action(() => runGraph({ rebuild: true }));

graph
  .command("stats")
  .description("Show graph statistics")
  .action(() => runGraph({ stats: true }));

program
  .command("dedup")
  .description("Scan wiki for duplicate entries and optionally remove shorter copies")
  .option("--fix", "auto-delete the shorter entry in each duplicate pair")
  .action((opts: { fix?: boolean }) => runDedup(opts));

program
  .command("consolidate")
  .description("Run self-healing: dedup, staleness check, contradiction detection")
  .option("--fix", "apply fixes for dedup (same as dedup --fix)")
  .option("--contradictions", "run contradiction detection (LLM)")
  .option("--evolve-graph", "extract entities and triples from capture body text to enrich knowledge graph")
  .option("--evolve", "autonomous wiki crystallization — extract durable knowledge from recent captures")
  .option("--dry-run", "show proposed actions without executing (use with --evolve)")
  .action((opts: { fix?: boolean; contradictions?: boolean; evolveGraph?: boolean; evolve?: boolean; dryRun?: boolean }) => runConsolidate(opts));

program
  .command("review")
  .description("Spaced repetition review — recall and rate knowledge items")
  .option("-g, --generate", "generate review items from captures")
  .option("-l, --limit <n>", "max items to review", parseInt)
  .action((opts: { generate?: boolean; limit?: number }) => runReview(opts));

program
  .command("quiz")
  .description("Active recall quiz — test knowledge from review items")
  .option("-l, --limit <n>", "number of questions", parseInt)
  .option("-m, --mode <mode>", "qa or cloze (default: qa)")
  .action((opts: { limit?: number; mode?: string }) => runQuiz({ limit: opts.limit, mode: opts.mode as "qa" | "cloze" | undefined }));

program
  .command("check")
  .description("Quick memory health check — staleness, gaps, coverage")
  .action(() => runCheck());

program
  .command("episodes")
  .description("Inspect Flyd's derived episodic memory: timeline | rebuild | verify | drill <node-id>")
  .argument("[action]", "timeline, rebuild, verify, or drill", "timeline")
  .argument("[node-id]", "episode node id for drill")
  .option("--budget <n>", "maximum timeline nodes", (value: string) => Number.parseInt(value, 10), 12)
  .action((action: string, nodeId: string | undefined, opts: { budget: number }) =>
    runEpisodes(action, nodeId, { budget: opts.budget })
  );

program
  .command("correct <topic> <correction>")
  .description("Write a correction to the knowledge base — updates wiki entry or creates new one")
  .option("--model <model>", "LLM model")
  .action((topic: string, correction: string, opts: { model?: string }) =>
    runCorrect(topic, correction, opts.model)
  );

const skillify = program
  .command("skillify")
  .description("Review and confirm pending skillify wiki proposals");

skillify
  .command("list")
  .description("List pending skillify proposals")
  .action(() => runSkillify("list"));

skillify
  .command("show <id>")
  .description("Show a pending skillify proposal")
  .action((id: string) => runSkillify("show", id));

skillify
  .command("confirm [id]")
  .description("Confirm a proposal (writes wiki on confirm)")
  .option("--all", "Confirm all pending proposals")
  .option("--revision <n>", "Expected proposal revision", parseInt)
  .action((id: string | undefined, opts: { all?: boolean; revision?: number }) =>
    runSkillify("confirm", id, opts)
  );

skillify
  .command("decline [id]")
  .description("Decline a pending proposal")
  .option("--all", "Decline all pending proposals")
  .option("--revision <n>", "Expected proposal revision", parseInt)
  .action((id: string | undefined, opts: { all?: boolean; revision?: number }) =>
    runSkillify("decline", id, opts)
  );

const jobs = program
  .command("jobs")
  .description("Bounded overnight work jobs (artifact-first, pull delivery)");

jobs
  .command("list")
  .description("List configured work jobs")
  .action(() => runJobsCommand("list"));

jobs
  .command("enable [target]")
  .description("Enable a job (default: morning-briefing)")
  .option("--project <name>", "Project id for overnight briefing")
  .action((target: string | undefined, opts: { project?: string }) =>
    runJobsCommand("enable", target, opts)
  );

jobs
  .command("disable [target]")
  .description("Disable a job")
  .action((target: string | undefined) => runJobsCommand("disable", target));

jobs
  .command("pause")
  .description("Global pause for all overnight jobs")
  .action(() => runJobsCommand("pause"));

jobs
  .command("resume")
  .description("Clear global jobs pause/kill")
  .action(() => runJobsCommand("resume"));

jobs
  .command("kill")
  .description("Set global KILL file for overnight jobs")
  .action(() => runJobsCommand("kill"));

jobs
  .command("run [target]")
  .description("Run a job now (default: morning-briefing)")
  .option("--project <name>", "Project id for overnight briefing")
  .action((target: string | undefined, opts: { project?: string }) =>
    runJobsCommand("run", target, opts)
  );

jobs
  .command("run-due")
  .description("Run enabled jobs whose local schedule slot is due")
  .option("--force", "Force even if catch-up already recorded")
  .action((opts: { force?: boolean }) => runJobsCommand("run-due", undefined, opts));

jobs
  .command("audits")
  .description("List recent job run audits")
  .action(() => runJobsCommand("audits"));

program
  .command("distill")
  .description("Backwards-distill raw captures into structured cache/notes/ for all projects")
  .option("--project <project>", "Distill only this project")
  .option("--limit <n>", "Max projects to process", parseInt)
  .option("--model <model>", "LLM model")
  .action((opts: { project?: string; limit?: number; model?: string }) =>
    runDistill(opts)
  );

program
  .command("interests")
  .description("Manage user interests — extracted from capture history")
  .option("--project <name>", "Filter by project")
  .option("--priority <topic:level>", "Set priority for a topic (e.g. 'react:high')")
  .option("--remove <topic>", "Delete an interest")
  .option("--sync", "Force re-extraction from captures")
  .action((opts: { project?: string; priority?: string; remove?: string; sync?: boolean }) =>
    runInterests(opts)
  );

program
  .command("research <topic>")
  .description("Research a topic using LLM, store results as a capture")
  .option("--model <model>", "LLM model")
  .action((topic: string, opts: { model?: string }) =>
    runResearch(topic, opts.model)
  );

program
  .command("plan <topic>")
  .description("Create a structured implementation plan from memory context")
  .option("--model <model>", "LLM model")
  .action((topic: string, opts: { model?: string }) =>
    runPlan(topic, opts.model)
  );

program
  .command("work")
  .description("List plans, show a plan as a checklist, or start one")
  .argument("[query]", "plan topic to show (omit for latest)")
  .option("--list", "list all plans")
  .option("--start", "hand the named plan to a fresh coding session")
  .option("--status", "show work index status via recall router")
  .action((query: string | undefined, opts: { list?: boolean; start?: boolean; status?: boolean }) => {
    if (opts.status) return runWorkStatus(query);
    if (opts.start) return runWork(query, { start: true });
    if (opts.list) return runWork("--list");
    return runWork(query);
  });

program
  .command("compound <topic>")
  .description("Synthesize captures about a topic into a structured learning document")
  .option("--model <model>", "LLM model")
  .action((topic: string, opts: { model?: string }) =>
    runCompound(topic, opts.model)
  );

program
  .command("daemon")
  .description("Background consolidation daemon — watches for changes and auto-processes")
  .argument("[action]", "start (default), stop, status, or backfill")
  .action(async (action?: string) => {
    const a = action ?? "start";
    if (a === "stop") {
      stopDaemon();
    } else if (a === "status") {
      daemonStatus();
    } else if (a === "backfill") {
      await runBackfill();
    } else {
      await runDaemon();
    }
  });

program
  .command("attention")
  .description("Scan captures for attention signals and generate report")
  .action(async () => {
    await runAttention();
  });

program
  .command("goal <title>")
  .description("Create or list goals (without args, lists all goals)")
  .argument("[action]", "list or update")
  .argument("[slug]", "goal slug for update")
  .argument("[status]", "new status (active, paused, achieved, abandoned)")
  .option("--deadline <date>", "deadline date (YYYY-MM-DD)")
  .action(async (title: string, action?: string, slug?: string, status?: string, opts?: { deadline?: string }) => {
    if (title === "list" || title === "ls") {
      await runGoalList();
    } else if (title === "update" && slug && status) {
      await runGoalUpdate(slug, status);
    } else {
      await runGoal(title, opts?.deadline);
    }
  });

program
  .command("tension")
  .description("Compute tension scores for all tracked goals")
  .action(async () => {
    await runTension();
  });

program
  .command("curiosity")
  .description("Generate questions and investigate patterns in captured data")
  .action(async () => {
    await runCuriosity();
  });

program
  .command("librarian <question>")
  .description("Evaluate evidence coverage for a question without synthesis")
  .action(async (question: string) => {
    const { retrieveRankedBrainEvidence } = await import("./lib/brain-retrieval.js");
    const { formatLibrarianSummary } = await import("./lib/librarian.js");
    const { evaluateLibrarianEvidence, extractKeywords } = await import("./commands/ask.js");
    const result = await retrieveRankedBrainEvidence(question);

    if (!result.entries.length) {
      console.log("no captures found");
      return;
    }

    const evaluation = await evaluateLibrarianEvidence(result.entries, extractKeywords(question), question);
    console.log(formatLibrarianSummary(evaluation.scored, evaluation.sufficiency));
  });

program
  .command("optimize-skill <name>")
  .description("Optimize a skill — propose improvements via executor/judge/optimizer loop")
  .option("--iterations <n>", "Max optimization iterations", parseInt)
  .option("--model <model>", "Optimizer LLM model")
  .option("--executor <model>", "Executor model for scoring")
  .option("--judge <model>", "Judge model for scoring (different from executor)")
  .option("--dry-run", "Show proposed rewrite without writing to disk")
  .option("--no-cache", "Regenerate task set from scratch")
  .option("--history", "Show optimization history for a skill")
  .action((name: string, opts: {
    iterations?: number;
    model?: string;
    executor?: string;
    judge?: string;
    dryRun?: boolean;
    noCache?: boolean;
    history?: boolean;
  }) => runOptimizeSkill(name, opts));

const wiki = program
  .command("wiki")
  .description("Manage the wiki");

wiki
  .command("init")
  .description("Initialize wiki directory structure with schema, index, and log")
  .option("--git", "Initialize git repo in wiki directory")
  .option("--open", "Launch Obsidian after init")
  .option("--force", "Re-create schema and Obsidian config (preserves wiki pages)")
  .action((opts: { git?: boolean; open?: boolean; force?: boolean }) => runWikiInit(opts));

program
  .command("ingest [source]")
  .description("Ingest captures into wiki (auto: batch from queue; manual: file or --topic; --all: retroactive)")
  .option("--topic", "Search raw captures for topic and ingest matches")
  .option("--all", "Retroactively process all raw captures into the wiki")
  .option("--write", "Execute (default: dry-run preview)")
  .option("--model <model>", "LLM model")
  .option("--limit <n>", "Max pages to create or update", parseInt)
  .action((source: string | undefined, opts: { topic?: boolean; write?: boolean; model?: string; limit?: number; all?: boolean }) => {
    if (!source && !opts.all) return runIngest("", { write: opts.write, model: opts.model, all: opts.all });
    return runIngest(source ?? "", opts);
  });

program
  .command("accept <id>")
  .description("Accept a dashboard suggestion")
  .action((id: string) => {
    const num = parseInt(id, 10);
    if (!isNaN(num)) {
      const suggestions = getActiveSuggestions();
      if (num >= 1 && num <= suggestions.length) {
        const s = acceptSuggestion(suggestions[num - 1].id);
        if (s) {
          console.log(`accepted: ${s.message}`);
          console.log(`action: ${s.action}`);
        }
        return;
      }
    }
    const s = acceptSuggestion(id);
    if (s) {
      console.log(`accepted: ${s.message}`);
      console.log(`action: ${s.action}`);
    } else {
      console.log(`suggestion "${id}" not found`);
    }
  });

program
  .command("dismiss <id>")
  .description("Dismiss a dashboard suggestion")
  .action((id: string) => {
    const num = parseInt(id, 10);
    if (!isNaN(num)) {
      const suggestions = getActiveSuggestions();
      if (num >= 1 && num <= suggestions.length) {
        const s = dismissSuggestion(suggestions[num - 1].id);
        if (s) console.log(`dismissed: ${s.message}`);
        return;
      }
    }
    const s = dismissSuggestion(id);
    if (s) console.log(`dismissed: ${s.message}`);
    else console.log(`suggestion "${id}" not found`);
  });

program
  .command("suggestions")
  .description("List pending suggestions")
  .action(() => {
    const suggestions = getActiveSuggestions();
    if (!suggestions.length) {
      console.log("no pending suggestions");
      return;
    }
    for (let i = 0; i < suggestions.length; i++) {
      console.log(`[${i + 1}] ${suggestions[i].message} → ${suggestions[i].action}`);
    }
  });

const repos = program
  .command("repos")
  .description("Manage Flyd repository registry");

repos
  .command("list")
  .description("List all tracked repositories")
  .action(() => runReposList());

repos
  .command("add <path>")
  .description("Add a repository to the registry")
  .option("--name <name>", "Override the repository name")
  .action((path: string, opts: { name?: string }) => runReposAdd(path, opts.name));

repos
  .command("remove <id>")
  .description("Remove a repository from the registry")
  .action((id: string) => runReposRemove(id));

repos
  .command("refresh")
  .description("Discover repositories and refresh Git observations")
  .action(() => runReposRefresh());

repos
  .command("prepare")
  .description("Ensure repos have AGENTS.md continuity protocol and PROJECT.md")
  .argument("[path]", "specific repository path (omit for all)")
  .action((path?: string) => runReposPrepare(path));

repos
  .command("reconcile")
  .description("Reconcile PROJECT.md with recent Git activity")
  .argument("[path]", "specific repository path (omit for all)")
  .action((path?: string) => runReposReconcile(path));

program
  .command("learning")
  .description("Inspect and govern conversation learning and dictation vocabulary")
  .option("--enable <source>", "Enable conversation.import or dictation.corrections")
  .option("--pause <source>", "Pause a learning source")
  .option("--disable <source>", "Disable a learning source")
  .option("--erase <source>", "Revoke and erase a source and its derived content")
  .option("--export <source>", "Export retained source evidence")
  .option("--import <file>", "Import attributed conversation JSON")
  .option("--approve <sequence>", "Approve a scoped vocabulary correction")
  .option("--reject <sequence>", "Reject or deactivate a vocabulary correction")
  .option("--process", "Process queued conversations")
  .option("--json", "Print the review as JSON")
  .action(runLearning);

program
  .command("import")
  .description("Import another assistant's conversation export into conversation learning: chatgpt <zip|folder|conversations.json> (dry run unless --write)")
  .argument("<kind>", "chatgpt")
  .argument("<path>", "the export zip, its extracted folder, or conversations.json")
  .option("--write", "Import the new conversations (default: dry-run summary)")
  .option("--json", "Print the summary as JSON")
  .action(async (kind: string, path: string, opts: { write?: boolean; json?: boolean }) => {
    const { runImport } = await import("./commands/import.js");
    await runImport(kind, path, opts);
  });

program
  .command("transitions")
  .description("Inspect, export, or erase transition-log data (governance)")
  .option("--json", "Structured JSON output")
  .option("--forget <sourceId>", "Erase a transition source (e.g. transition.overlay) — irreversible")
  .option("--export <sourceId>", "Export every stored event for a transition source")
  .action((opts: { json?: boolean; forget?: string; export?: string }) => runTransitions(opts));

program
  .command("purge-test-records")
  .description("One-off: remove test-generated rows (test models, fixture sessions and beliefs) from intelligence.sqlite, after a timestamped backup in ~/.flyd/backups")
  .option("--dry-run", "Count what would be deleted; change nothing")
  .action(async (opts: { dryRun?: boolean }) => {
    const { runPurgeTestRecords } = await import("./commands/purge-test-records.js");
    await runPurgeTestRecords(opts);
  });

const tasks = program
  .command("tasks")
  .description("Manage work tasks");

tasks
  .command("list")
  .description("List open tasks across projects")
  .action(() => runTasksList());

tasks
  .command("all")
  .description("List all tasks (including done)")
  .action(() => runTasksAll());

tasks
  .command("add <description>")
  .description("Add a task")
  .option("--project <id>", "Project ID")
  .option("--priority <level>", "high, medium, or low")
  .action((description: string, opts: { project?: string; priority?: string }) =>
    runTasksAdd(description, opts)
  );

tasks
  .command("done <id>")
  .description("Mark task as done")
  .action((id: string) => runTasksDone(id));

tasks
  .command("block <id>")
  .description("Mark task as blocked")
  .action((id: string) => runTasksBlock(id));

tasks
  .command("cancel <id>")
  .description("Cancel a task")
  .action((id: string) => runTasksCancel(id));

tasks
  .command("delete <id>")
  .description("Delete a task permanently")
  .action((id: string) => runTasksDelete(id));

tasks
  .command("sync")
  .description("Sync tasks from PROJECT.md files")
  .action(() => runTasksSync());

// Some installs link the `flyd` binary straight at dist/index.js, bypassing
// entry.ts. Without this hand-off, `flyd doctor` and friends fell through to
// the bare-text capture and were silently saved as memory notes.
// Every first word entry.ts dispatches must be listed here.
const ENTRY_COMMANDS = new Set([
  "doctor", "evidence", "eval", "future", "trajectory", "decisions",
  "whatsapp", "accounts", "mobile", "memory-index",
]);
const viaEntry = (globalThis as { __flydEntry?: boolean }).__flydEntry === true;

(!viaEntry && ENTRY_COMMANDS.has(process.argv[2] ?? "")
  ? import("./entry.js").then(() => undefined)
  : program.parseAsync())
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`flyd: ${message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    closeStore();
    closeDb();
  });
