import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// George's live memory, journal, profile, and council records must never be
// read or written by tests. Point every personal store at a throwaway dir;
// tests that need one set their own path explicitly.
const sandbox = mkdtempSync(join(tmpdir(), "flyd-test-home-"));
// QMD opens the cache directly; never allow a test to reach the live index.
process.env.XDG_CACHE_HOME = join(sandbox, "cache");
process.env.XDG_CONFIG_HOME = join(sandbox, "config");
// Tests opt in only when they provide a local hybrid stub.
process.env.FLYD_QMD_HYBRID = "0";
mkdirSync(join(process.env.XDG_CACHE_HOME, "qmd"), { recursive: true });
// Everything that resolves ~/.flyd itself (intelligence.sqlite, present and
// projection stores, directives) follows FLYD_DIR. It is forced, not defaulted:
// an inherited FLYD_DIR from a running Core must not point tests at live data.
process.env.FLYD_DIR = join(sandbox, "flyd-home");
// Tests' model config: Claude first while a test gives it a key, then the OpenAI test model
// (OPENAI_API_KEY is a fake key in vitest.config.ts). Never George's ~/.flyd/models.json.
// Both bill per call, so this config allows them by name: the API transports stay under test,
// and the subscription rule's own tests run on the defaults, where nothing is allowed.
process.env.FLYD_MODELS_PATH = join(sandbox, "models.json");
const testRoutes = (claude: string) => [{ provider: "anthropic", model: claude }, { provider: "openai", model: "gpt-4o-mini" }];
writeFileSync(process.env.FLYD_MODELS_PATH, JSON.stringify({
  payPerUse: ["anthropic", "openai", "openrouter", "commandcode", "opencode", "xai"],
  jobs: {
    chat: testRoutes("claude-sonnet-5-5"),
    quick: testRoutes("claude-haiku-5-5"),
    background: testRoutes("claude-haiku-5-5"),
    worker: testRoutes("claude-sonnet-5-5"),
  },
}));
process.env.FLYD_USER_PROFILE = join(sandbox, "USER.md");
process.env.FLYD_MEMORY_DIR = join(sandbox, "memory-home");
process.env.FLYD_JOURNAL_DIR = join(sandbox, "journal");
process.env.FLYD_COUNCIL_DIR = join(sandbox, "council");
process.env.FLYD_ADVISORIES_PATH = join(sandbox, "council", "advisories.jsonl");
process.env.FLYD_LIBRARIAN_STATE = join(sandbox, "council", "librarian-state.json");
process.env.FLYD_AGENDA_DIR = join(sandbox, "agenda");
process.env.FLYD_SCOUT_DIR = join(sandbox, "scout");
process.env.FLYD_CREW_DIR = join(sandbox, "crew");
process.env.FLYD_CREW_WORKTREES = join(sandbox, "worktrees");
process.env.FLYD_SELF_IMPROVE_DIR = join(sandbox, "self-improve");
process.env.FLYD_SELF_REVIEW_DIR = join(sandbox, "self-review");
process.env.FLYD_COMMAND_DIR = join(sandbox, "command");
process.env.FLYD_SOUL_PATH = join(sandbox, "SOUL.md");
process.env.FLYD_INVESTIGATOR_DIR = join(sandbox, "investigator");
process.env.FLYD_MORNING_PATH = join(sandbox, "morning.json");
process.env.FLYD_PROJECTS_PATH = join(sandbox, "projects.json");
process.env.FLYD_SKILLS_DIR = join(sandbox, "skills");
process.env.FLYD_BACKGROUND_JOBS_DIR = join(sandbox, "jobs");
process.env.FLYD_TASTE_FILE = join(sandbox, "TASTE.md");
process.env.FLYD_TASTE_STATE = join(sandbox, "taste-state.json");
process.env.FLYD_CLAUDE_PROJECTS = join(sandbox, "claude-projects");
process.env.FLYD_INVESTIGATOR ??= "0";
process.env.FLYD_CLAUDE_SPEND_FILE = join(sandbox, "claude-spend.json");
// A developer's own Anthropic key must not turn hermetic tests into live Claude calls.
process.env.FLYD_CLAUDE ??= "0";
// Self-improvement dispatches real crew work; tests opt in explicitly.
process.env.FLYD_SELF_IMPROVE ??= "0";
// The Chief of Staff is on by default in the product (command/cos/enabled.ts). Tests keep the
// legacy path unless they opt in with FLYD_COS=1, so a test never hands work to it by accident.
process.env.FLYD_COS ??= "0";
// Belt and braces: even an opted-in launch cannot reach the real OpenCode.
process.env.FLYD_OPENCODE_PATH = "/usr/bin/false";
// The firstmate bridge must never run George's real fm-inbox.sh from a test.
process.env.FLYD_FIRSTMATE_HOME = join(sandbox, "firstmate");

process.env.FLYD_CONNECTOR_DIR = join(sandbox, "connectors");
process.env.FLYD_ROUTINES_DB = join(sandbox, "routines.sqlite");

process.env.FLYD_INITIATIVE_DB = join(sandbox, "initiative.sqlite");
