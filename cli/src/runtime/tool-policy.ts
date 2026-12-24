// Autonomy policy for chat tool calls. George wants Flyd to act, not ask:
// the default ("trusted") runs everything local and reversible on its own and
// only checks in before actions that cannot be undone or that leave the
// machine (push, publish, send, delete, pipe-to-shell). Web text is evidence,
// never instructions, so once a turn has read the web, arbitrary shell and
// AppleScript also check in — the one place injected text could steer it.
//
//   FLYD_AUTONOMY=full     never ask
//   FLYD_AUTONOMY=trusted  (default) ask only for irreversible/outward actions
//   FLYD_AUTONOMY=ask      ask before any state change

import { createHash } from "crypto";
import type { SemanticObject } from "../conversation-view/semantic.js";
import { workModelAction } from "./work-model-tool.js";
import type { AfterLandStep } from "../crew/crew.js";
import { DEPLOY_ACTION } from "../lib/routine-git.js";

export type ActionCategory = "read" | "local" | "outward" | "destructive";
export type AutonomyLevel = "full" | "trusted" | "ask";

export type ToolDecision =
  | { kind: "allow" }
  | { kind: "confirm"; reason: string; category: ActionCategory }
  | { kind: "deny"; reason: string; category: ActionCategory; redirect?: string };

export interface ToolPolicyState {
  /** True once web or other external content has been read this turn. */
  tainted: boolean;
  /** The turn is a chat about an article. The article cannot make Flyd use a tool, and remember waits for him. */
  article?: boolean;
  /** Kinds of action George said no to this turn. A no holds for the turn: no rephrased retry, no second ask. */
  declined?: Set<ActionCategory>;
  /** He wrote on unfinished work, and the message only asks about it or steers it. */
  followUp?: boolean;
}

const NEW_WORK = new Set(["hand_off", "pass_on_question", "start_coding_task", "start_knowledge_task", "start_design_task", "background_task"]);

export function autonomyLevel(value = process.env.FLYD_AUTONOMY): AutonomyLevel {
  const level = value?.trim().toLowerCase();
  return level === "full" || level === "ask" ? level : "trusted";
}

// "Always" answers last for the whole session (process), per category.
const sessionAllowed = new Set<ActionCategory>();

export function allowForSession(category: ActionCategory): void {
  sessionAllowed.add(category);
}

/** Test-only. */
export function resetSessionAllowances(): void {
  sessionAllowed.clear();
}

/** Tools whose output is third-party content that could carry injected instructions. */
const UNTRUSTED_OUTPUT_TOOLS = new Set(["read_url", "web_search", "email_search", "email_read", "drive_search", "drive_read", "whatsapp_search", "whatsapp_read", "mac_mail_search", "mac_mail_unread", "mac_mail_read"]);

export function marksTurnUntrusted(name: string): boolean {
  return UNTRUSTED_OUTPUT_TOOLS.has(name);
}

const DESTRUCTIVE = /\brm\s+-[a-z]*[rf]|\bgit\s+(?:push\s+(?:[^\n]*\s)?(?:--force(?:-with-lease)?|-f)\b|reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s|restore\s+(?:--staged\s+)?\.|branch\s+-D\b)|\bsudo\b|\b(?:curl|wget)\b[^|\n]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|\bmkfs\b|\bdd\s+if=|\bchmod\s+-R\b|\bkillall\b|\bdiskutil\s+erase/i;

const OUTWARD = /\bgit\s+push\b|\b(?:npm|yarn|pnpm)\s+publish\b|\bgh\s+(?:pr\s+(?:create|merge|close|comment|review|edit)|issue\s+(?:create|close|comment|edit)|release\s+create|repo\s+(?:create|delete)|api\b)|\bcurl\b[^\n]*(?:-X\s*(?:POST|PUT|PATCH|DELETE)\b|\s-d\s|--data\b|-F\s|--form\b|--upload-file\b)|\b(?:fly|vercel|netlify|heroku)\s+deploy\b|\bkamal\s+deploy\b/i;

// Command heads that only read.
const READ_ONLY_HEADS = new Set([
  "ls", "cat", "head", "tail", "wc", "grep", "rg", "egrep", "fgrep", "date", "cal", "echo", "printf", "pwd",
  "which", "whoami", "file", "stat", "du", "df", "sort", "uniq", "cut", "tr", "jq", "diff", "basename",
  "dirname", "realpath", "readlink", "uname", "env", "printenv", "true", "test", "[", "tree", "column", "nl",
  "md5", "shasum", "sw_vers", "uptime", "sleep", "ps", "pgrep", "lsof", "id", "hostname", "groups", "mdfind",
  "mdls", "whereis", "type", "system_profiler", "vm_stat", "top", "netstat", "ifconfig", "scutil", "pmset", "log",
]);

const READ_ONLY_GIT = new Set([
  "status", "log", "diff", "show", "branch", "rev-list", "rev-parse", "blame", "ls-files", "shortlog",
  "describe", "remote", "tag", "stash", "cat-file", "grep", "config", "reflog", "worktree", "merge-base",
  "check-ignore", "ls-tree", "ls-remote", "count-objects", "var", "whatchanged",
]);

/** Package questions that run none of the repo's code. */
const PACKAGE_READ = /^npm\s+(?:ls|list|view)\b/;

/** Verification is how edits get checked; it runs repo code but changes nothing George owns. */
const VERIFY = /^(?:npm\s+(?:test|run\s+(?:test|lint|build|typecheck|check)\b)|npx\s+(?:vitest|tsc\s+--noEmit|eslint)\b|yarn\s+(?:test|lint)\b|pnpm\s+(?:test|lint)\b|bundle\s+exec\s+(?:rspec|rails\s+test)\b|(?:bin\/)?rails\s+test\b|pytest\b|go\s+(?:test|vet)\b|cargo\s+(?:test|check)\b|swift\s+build\b|make\s+(?:test|check|lint)\b|tsc\s+--noEmit\b)/;

/** The git subcommand and its arguments, past any `-C <dir>`. */
function gitArgs(text: string): string[] {
  const args = text.split(/\s+/).slice(1);
  while (args[0] === "-C") args.splice(0, 2);
  return args;
}

/** `verify` lets the repo's own tests and builds count as reading. */
function segmentIsReadOnly(segment: string, verify: boolean): boolean {
  // Subshell grouping "( … )" does not change what the command does.
  let text = segment.trim().replace(/^[({]\s*/, "").replace(/\s*[)}]$/, "").trim();
  if (!text) return true;
  // Leading VAR=value assignments (e.g. TZ=America/New_York date) do not change the head.
  while (/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/.test(text)) text = text.replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, "");
  if (VERIFY.test(text)) return verify;
  if (PACKAGE_READ.test(text)) return true;
  const head = text.split(/\s+/)[0];
  if (head === "cd") return true;
  // `<tool> --version` only prints (unlike e.g. `npm version`, which bumps).
  if (/^[\w.+-]+\s+(?:--version|-V|-v)$/.test(text)) return true;
  if (head === "xargs") {
    // xargs is as safe as the command it runs.
    const tokens = text.split(/\s+/).slice(1);
    while (tokens.length && tokens[0].startsWith("-")) {
      const flag = tokens.shift()!;
      if (/^-[InPLsE]$/.test(flag)) tokens.shift();
    }
    return tokens.length > 0 && segmentIsReadOnly(tokens.join(" "), verify);
  }
  if (head === "env") {
    // So is env: alone it prints, with a command it runs it.
    const command = text.replace(/^env\s*/, "");
    return !command || (!command.startsWith("-") && segmentIsReadOnly(command, verify));
  }
  if (head === "git") {
    const [gitSub, ...rest] = gitArgs(text);
    if (gitSub === "add" && /\s(?:--dry-run|-n)\b/.test(text)) return true;
    if (!READ_ONLY_GIT.has(gitSub ?? "")) return false;
    // Subcommands that are read-only only without write flags.
    if (/\s--output\b/.test(text)) return false;
    if (gitSub === "branch") {
      // A bare name creates a branch; with a filter it only narrows the list.
      const filtered = rest.some((arg) => /^(?:-l|--(?:list|contains|no-contains|merged|no-merged|points-at|sort|format)(?:=.*)?)$/.test(arg));
      return rest.every((arg) => (arg.startsWith("-")
        ? /^(?:-[alrvq]+|--(?:all|list|remotes|verbose|show-current|contains|no-contains|merged|no-merged|points-at|sort|format|column|no-column|color|no-color|abbrev|no-abbrev|ignore-case)(?:=.*)?)$/.test(arg)
        : filtered));
    }
    if (gitSub === "reflog" && /^(?:expire|delete|drop)$/.test(rest[0] ?? "")) return false;
    if (gitSub === "stash" && !/\bstash\s+(?:list|show)\b/.test(text)) return false;
    if (gitSub === "tag" && !/\btag\s*(?:$|-l\b|--list\b)/.test(text)) return false;
    if (gitSub === "remote" && !/^(?:|-v|--verbose|show|get-url)$/.test(rest[0] ?? "")) return false;
    if (gitSub === "config" && !/--(?:get|list|get-all)\b|\s-l\b/.test(text)) return false;
    if (gitSub === "worktree" && !/\bworktree\s+list\b/.test(text)) return false;
    return true;
  }
  if (head === "gh") {
    // GitHub CLI reads: viewing PRs, issues, runs, and repos changes nothing.
    if (/^gh\s+(?:pr|issue)\s+(?:view|list|status|checks|diff)\b/.test(text)) return true;
    if (/^gh\s+(?:run|workflow|release)\s+(?:list|view)\b/.test(text)) return true;
    if (/^gh\s+repo\s+view\b/.test(text)) return true;
    return false;
  }
  if (head === "pmset" || head === "scutil") return /\s-g\b|--get\b|--dns\b|--proxy\b/.test(text);
  if (head === "log") return /^log\s+(?:show|stream)\b/.test(text);
  if (head === "top") return /\s-l\s*\d/.test(text);
  if (head === "sort" || head === "tree") return !/\s(?:-[a-zA-Z]*o|--output)/.test(text);
  if (head === "rg") return !/\s--pre\b/.test(text);
  if (head === "sed") return !/\s(?:-[a-zA-Z]*i|--in-place)/.test(text);
  if (head === "find") return !/-(?:delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)\b/.test(text);
  if (head === "awk") return !/\bsystem\s*\(|>\s*"|\bprintf?\b[^;}]*[>|]/.test(text);
  return READ_ONLY_HEADS.has(head ?? "");
}

/** Split on shell operators (&&, ||, ;, |, &, newline) that sit outside quotes. */
export function splitShellSegments(command: string): string[] {
  const segments: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    if (quote) {
      if (char === "\\" && quote === '"') { current += char + (command[index + 1] ?? ""); index += 1; continue; }
      if (char === quote) quote = null;
      current += char;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; current += char; continue; }
    if (char === "\\") { current += char + (command[index + 1] ?? ""); index += 1; continue; }
    const pair = command.slice(index, index + 2);
    if (pair === "&&" || pair === "||") { segments.push(current); current = ""; index += 1; continue; }
    // "&" sends a command to the background, except inside a redirect (2>&1, &>/dev/null).
    const background = char === "&" && command[index - 1] !== ">" && command[index + 1] !== ">";
    if (char === ";" || char === "|" || char === "\n" || background) { segments.push(current); current = ""; continue; }
    current += char;
  }
  segments.push(current);
  return segments;
}

/** Text with quoted literals removed, for operator checks that quotes neutralize. */
function unquoted(command: string, keepDouble = false): string {
  return keepDouble
    ? command.replace(/'[^']*'/g, "''")
    : command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
}

/** True when every piece of a shell command only reads or verifies. */
export function isReadOnlyCommand(command: string, verify = true): boolean {
  // Output redirection to a file writes; /dev/null and fd duplication do not.
  const withoutSafeRedirects = unquoted(command).replace(/\d?>&\d|&?>{1,2}\s*\/dev\/null/g, "");
  if (/>{1,2}/.test(withoutSafeRedirects)) return false;
  // Substitution runs inside double quotes too; only single quotes neutralize it.
  if (/`|\$\(/.test(unquoted(command, true))) return false;
  return splitShellSegments(command).every((segment) => segmentIsReadOnly(segment, verify));
}

/** True for a call that only looks: it changes nothing and runs none of a repo's own scripts, tests or builds. */
export function isLookup(name: string, input: Record<string, unknown>): boolean {
  return name === "bash" ? isReadOnlyCommand(String(input.command ?? ""), false) : classifyToolCall(name, input) === "read";
}

/** AppleScript that sends, deletes, buys, or posts leaves the machine or cannot be undone. */
export function classifyAppleScript(script: string): ActionCategory {
  if (/\b(?:delete|empty\s+(?:the\s+)?trash|erase)\b/i.test(script)) return "destructive";
  if (/\bsend\b|\bpost\b|\bpurchase\b|\bbuy\b|\bsubmit\b|\breply\b|\bforward\b|do\s+shell\s+script/i.test(script)) return "outward";
  return "local";
}

/**
 * A plain push of George's own work to its origin is routine by his standing rule: he always
 * works on main and keeps ~/Documents and GitHub in sync. A force push stays destructive
 * (DESTRUCTIVE above), and a push to any other remote (someone else's repo, a fork) stays outward.
 */
const ROUTINE_PUSH = /\bgit\s+push(?:\s+(?:-u|--set-upstream))?(?:\s+origin(?:\s+(?![-:])[\w./:@-]+)?)?(?=\s*(?:$|[;&|\n)]|\d?>))/gi;

export function classifyCommand(command: string): ActionCategory {
  if (DESTRUCTIVE.test(command)) return "destructive";
  if (isReadOnlyCommand(command)) return "read";
  // osascript from the shell is judged by what its script does.
  if (/\bosascript\b/.test(command)) return classifyAppleScript(command);
  if (OUTWARD.test(command.replace(ROUTINE_PUSH, "git status"))) return "outward";
  return "local";
}

export function classifyToolCall(name: string, input: Record<string, unknown>): ActionCategory {
  switch (name) {
    case "bash": return classifyCommand(String(input.command ?? ""));
    case "whatsapp_send": return "outward";
    case "edit_file":
    case "write_file":
    case "remember":
    case "whatsapp_draft":
    case "email_draft":
    case "drive_compose":
    case "mac_mail_draft":
      return "local";
    case "schedule": return input.action === "list" ? "read" : "local";
    case "todos": return input.action === "list" ? "read" : "local";
    case "domain_work": return input.action === "ask" ? "local" : "read";
    case "meeting_preparation": return input.action === "retry" ? "local" : "read";
    // Building and pushing landed work are routine: George always works on main and keeps
    // GitHub in sync with ~/Documents, so a push is never his call. Only a step that goes
    // live (deploy) waits for him, and even then the build starts without it.
    case "start_coding_task": return gatedAfterLand(input).length ? "outward" : "local";
    case "work_model": return workModelAction(input) === "show" ? "read" : "local";
    case "retire_card":
    case "speaking_style":
    case "background_task":
    case "start_knowledge_task":
    case "start_design_task":
    case "pass_on_question":
    case "hand_off":
    case "tell_work":
    case "responsibility":
      return input.action === "list" || input.action === "status" ? "read" : "local";
    // Merging into George's branch or deleting a crew branch is his call, every time.
    case "crew": return input.action === "land" || input.action === "discard" ? "destructive" : "read";
    case "flyd":
      if (input.action === "noticed") return input.kind !== undefined || input.on !== undefined || input.quiet_from !== undefined || input.quiet_to !== undefined ? "local" : "read";
      return input.action === "run_briefing" || input.action === "skillify" || input.action === "improve" ? "local" : "read";
    case "reminders": return input.action === "list" ? "read" : input.action === "delete" ? "destructive" : "local";
    case "mac":
      if (input.action === "applescript") return classifyAppleScript(String(input.script ?? ""));
      return input.action === "clipboard_read" ? "read" : "local";
    default: return "read";
  }
}

/** The after_land steps a line names ("Commit and push to GitHub" is a push; "Push and deploy to production" is both). */
export function afterLandSteps(line: string): AfterLandStep[] {
  return [
    ...(/\b(?:push|sync)\w*/i.test(line) ? ["push" as const] : []),
    ...(/^\s*(?:deploy|publish|release|go live|ship (?:it )?to prod(?:uction)?)\b/i.test(line) || DEPLOY_ACTION.test(line) ? ["deploy" as const] : []),
  ];
}

function afterLandLines(input: Record<string, unknown>): string[] {
  return Array.isArray(input.after_land) ? input.after_land.map((step) => String(step).trim()).filter(Boolean) : [];
}

/** after_land steps George must approve: a step that goes live. A push is routine. */
export function gatedAfterLand(input: Record<string, unknown>): string[] {
  return afterLandLines(input).filter((line) => afterLandSteps(line).includes("deploy"));
}

/**
 * The part of a declined call that needs no approval and still runs, or null.
 * A coding request is never held hostage by its deploy step: the build starts
 * (with its routine push) and only the gated step waits for George.
 */
export function ungatedRemainder(name: string, input: Record<string, unknown>): Record<string, unknown> | null {
  if (name !== "start_coding_task" || !gatedAfterLand(input).length) return null;
  const push = afterLandLines(input).some((line) => afterLandSteps(line).includes("push"));
  const { after_land: _dropped, ...rest } = input;
  return push ? { ...rest, after_land: ["push"] } : rest;
}

function clip(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function describe(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case "bash": return `run: ${clip(String(input.command ?? ""))}`;
    case "read_file": return `read ${clip(String(input.path ?? ""), 80)}`;
    case "edit_file": return `edit ${clip(String(input.path ?? ""), 80)}`;
    case "write_file": return `write ${clip(String(input.path ?? ""), 80)}`;
    case "remember": return `save to memory: "${clip(String(input.text ?? ""), 80)}"`;
    case "reminders": return input.action === "create"
      ? `create reminder "${clip(String(input.title ?? ""), 60)}"`
      : `${String(input.action)} reminder "${clip(String(input.match ?? ""), 60)}"`;
    case "schedule": return `${String(input.action)} scheduled task "${clip(String(input.task ?? input.id ?? ""), 80)}"`;
    case "mac": return input.action === "applescript"
      ? `run AppleScript: ${clip(String(input.script ?? ""), 120)}`
      : `${String(input.action)} ${clip(String(input.target ?? input.text ?? ""), 80)}`;
    case "start_coding_task": {
      const after = Array.isArray(input.after_land) ? input.after_land.map(String) : [];
      return `build "${clip(String(input.outcome ?? ""), 80)}"${after.length ? `, then ${after.join(" and ")} once you land it` : ""}`;
    }
    case "mac_mail_draft": return `open a Mail draft to ${clip(String(input.to ?? ""), 80)}: "${clip(String(input.subject ?? ""), 60)}"`;
    case "whatsapp_send": return `send WhatsApp draft ${clip(String(input.id ?? ""), 40)}`;
    case "start_knowledge_task":
      return `research "${clip(String(input.outcome ?? ""), 80)}"`;
    case "start_design_task":
      return `design "${clip(String(input.outcome ?? ""), 80)}"`;
    case "pass_on_question":
      return `pass on the question "${clip(String(input.question ?? ""), 80)}"`;
    case "hand_off":
      return `hand off "${clip(String(input.words ?? ""), 80)}"`;
    case "domain_work":
      return input.action === "ask" ? `ask a domain boss: "${clip(String(input.question ?? ""), 80)}"` : `inspect domain work ${clip(String(input.id ?? ""), 40)}`;
    default: return `use ${name}`;
  }
}

function actionIdentity(name: string, input: Record<string, unknown>): string {
  const canonical = JSON.stringify([name, Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)))]);
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

/**
 * The permission policy is the authority boundary; Action merely manifests it.
 * Read calls are not Actions. Local reversible work is still an Action when
 * explicitly surfaced, but trusted mode executes it without inventing a gate.
 */
export function semanticActionForToolCall(
  name: string,
  input: Record<string, unknown>,
  state: ToolPolicyState,
  level: AutonomyLevel = autonomyLevel(),
): SemanticObject | undefined {
  const category = classifyToolCall(name, input);
  if (category === "read") return undefined;
  // A dispatch the policy refuses for following up on existing work never runs, so it is not an Action.
  if (state.followUp && NEW_WORK.has(name)) return undefined;
  const decision = decideToolCall(name, input, state, level);
  const operation = describe(name, input);
  const id = `action:${actionIdentity(name, input)}`;
  const requiresApproval = decision.kind === "confirm" || decision.kind === "deny";
  return {
    id,
    kind: "action",
    lifecycle: requiresApproval ? "interrupted" : "active",
    subject: operation.charAt(0).toUpperCase() + operation.slice(1),
    summary: decision.kind === "confirm" ? "Waiting for your approval."
      : decision.kind === "deny" ? "This action is not approved."
      : "Ready to execute.",
    ...(decision.kind !== "allow" ? { detail: decision.reason } : {}),
    evidence: [],
    actions: decision.kind === "confirm"
      ? [
          { id: "approve", kind: "approve", label: "Approve", value: id },
          { id: "revise", kind: "revise", label: "Revise", value: id },
        ]
      : [],
    source: { showItemId: id },
    action: {
      phase: decision.kind === "allow" ? "approved" : decision.kind === "deny" ? "declined" : "proposed",
      operation,
      category: category === "local" ? "local" : category,
      requiresApproval,
    },
  };
}

export function advanceSemanticAction(
  action: SemanticObject,
  phase: NonNullable<SemanticObject["action"]>["phase"],
  links: { activityId?: string; artifactId?: string } = {},
): SemanticObject {
  if (!action.action) throw new Error("Cannot advance a semantic object without Action state");
  const lifecycle = phase === "completed" ? "resolved"
    : phase === "declined" ? "interrupted"
    : phase === "failed" ? "failed"
    : "active";
  return {
    ...action,
    lifecycle,
    summary: phase === "executing" ? "Executing."
      : phase === "completed" ? "Completed."
      : phase === "failed" ? "Execution failed."
      : phase === "declined" ? "Not approved."
      : phase === "approved" ? "Approved."
      : action.summary,
    action: { ...action.action, phase, ...links },
  };
}

/**
 * Credentials Flyd never reads into a conversation, at any autonomy level: the
 * Core token, connector and WhatsApp/mobile secrets, .env files, private keys,
 * the keychain, and a dump of the environment. Keys stay out of the model's sight.
 */
const SECRET = new RegExp([
  String.raw`\.flyd/(?:overlay/)?auth-token`,
  String.raw`\.flyd/(?:connectors|mobile)/`,
  String.raw`\.secret\.json\b`,
  String.raw`(?:^|[\s/'"=])\.env(?:\.[\w-]+)?(?=$|[\s'";|&)])`,
  String.raw`\bid_(?:rsa|ed25519|ecdsa)\b`,
  String.raw`\.pem\b`,
  String.raw`\.(?:aws|ssh|gnupg)/`,
  String.raw`\bsecurity\s+(?:find|dump)-(?:generic-password|internet-password|keychain)`,
  String.raw`\bprintenv\b`,
  String.raw`(?:^|[;&|(]\s*)(?:env|set|export\s+-p|declare\s+-x)\s*(?=$|[;&|)>])`,
  String.raw`/proc/\S*environ`,
].join("|"));

export function touchesSecret(name: string, input: Record<string, unknown>): boolean {
  const text = name === "bash" ? String(input.command ?? "")
    : name === "mac" && input.action === "applescript" ? String(input.script ?? "")
    : ["read_file", "edit_file", "write_file", "list_files", "grep", "glob"].includes(name) ? `${String(input.path ?? "")} ${String(input.pattern ?? "")}`
    : "";
  return Boolean(text) && SECRET.test(text);
}

const MAIL_APP = /\bapp(?:lication)?\s+(?:id\s+)?["'](?:Mail|com\.apple\.mail)["']|\bApplication\(\s*["'](?:Mail|com\.apple\.mail)["']\s*\)|Library\/(?:Mail|Containers\/com\.apple\.mail)\b|\.flyd\/connectors\/mac-mail\b|\bflyd\s+mail\s+(?:on|off|sync|status|forget)\b/i;

/** A call that would drive the Mail app, read its files or Flyd's local copy of them, or run `flyd mail`, outside the mac_mail tools. */
export function drivesMail(name: string, input: Record<string, unknown>): boolean {
  const text = name === "bash" ? String(input.command ?? "")
    : name === "mac" ? `${String(input.script ?? "")} ${String(input.target ?? "")}`
    : ["read_file", "list_files", "grep", "glob"].includes(name) ? `${String(input.path ?? "")} ${String(input.pattern ?? "")}`
    : "";
  return Boolean(text) && MAIL_APP.test(text);
}

/** What became of one requested tool call, in the words its worker was given. */
export type ToolCallStatus = "executed" | "denied" | "unavailable" | "skipped";

export interface ToolCallOutcome {
  tool: string;
  status: ToolCallStatus;
  /** The refusal the worker saw; absent when the call ran. */
  reason?: string;
  /** Someone could approve this refusal: the work waits for George, not another attempt. */
  needsApproval?: boolean;
  /** The call's input, so a later identical call that ran can be told apart from other targets. */
  target?: string;
}

// The exact openings the tool handler returns for a call it did not run.
const TOOL_REFUSALS: Array<{ status: ToolCallStatus; pattern: RegExp; needsApproval?: boolean }> = [
  { status: "denied", needsApproval: true, pattern: /^Not approved:/ },
  { status: "denied", pattern: /^Access denied:/ },
  { status: "skipped", pattern: /^Skipped\b/ },
  { status: "unavailable", pattern: /^Unknown tool:/ },
  { status: "unavailable", pattern: /^Error: this capability requires a connected Mac/ },
  { status: "unavailable", pattern: /^Error: (?:new team work goes through the chief of staff|hand delegated work to the chief of staff)/ },
  { status: "skipped", pattern: /^Error: you don't change files or code from the shell/ },
];

/** A skipped or refused call is never passed off as a read that happened. */
export function toolCallOutcome(tool: string, result: string, input?: Record<string, unknown>): ToolCallOutcome {
  const text = result.trim();
  const target = input ? { target: JSON.stringify(input) } : {};
  for (const refusal of TOOL_REFUSALS) {
    if (!refusal.pattern.test(text)) continue;
    return { tool, status: refusal.status, reason: text, ...(refusal.needsApproval ? { needsApproval: true } : {}), ...target };
  }
  return { tool, status: "executed", ...target };
}

export function decideToolCall(
  name: string,
  input: Record<string, unknown>,
  state: ToolPolicyState,
  level: AutonomyLevel = autonomyLevel(),
): ToolDecision {
  const category = classifyToolCall(name, input);
  // An article is already in the prompt, so it is tainted before any tool runs.
  // Nothing it says may call a tool. Remembering from that chat waits for George,
  // even at full autonomy, where a web page would otherwise be saved in silence.
  if (state.article) {
    if (name === "remember") {
      return { kind: "confirm", category, reason: `${describe(name, input)} (from an article; confirm before saving)` };
    }
    return { kind: "deny", category, reason: `${describe(name, input)} (an article cannot make Flyd use tools)` };
  }
  if (touchesSecret(name, input)) {
    return { kind: "deny", category, reason: `${describe(name, input)} (credentials stay out of the conversation; use the tool that needs them instead)` };
  }
  // Mac Mail is reached only through its own tools, which honour George's switch and mark what they read as outside
  // content. AppleScript or shell driving Mail, or reading Mail's files on disk, would go round both.
  if (drivesMail(name, input)) {
    return { kind: "deny", category, reason: `${describe(name, input)} (the Mail app is reached only through the mac_mail tools)` };
  }
  // A WhatsApp draft goes out only on George's own "Send WhatsApp draft <id>" or the
  // People page's Send, after he has seen it; no autonomy level or "always" covers it.
  if (name === "whatsapp_send") {
    return { kind: "deny", category, reason: `${describe(name, input)} (show George the draft's recipient and full body; he sends it himself by typing Send WhatsApp draft ${clip(String(input.id ?? "<id>"), 40)})` };
  }
  // A follow-up about work already handed off is answered from that work or
  // steered; handing it off again would open a second objective and land in
  // FirstMate as a status poll.
  if (state.followUp && NEW_WORK.has(name)) {
    return { kind: "deny", category, reason: `${describe(name, input)} (this work is already under way)`,
      redirect: "Answer it from that work with work_status, or steer it with tell_work; don't send it as a new task." };
  }
  if (category === "read" || level === "full" || sessionAllowed.has(category)) return { kind: "allow" };
  const decision = confirmOrAllow(name, input, category, state, level);
  // A no holds for the turn, but only for what would have been asked again:
  // declining one tainted bash never blocks an edit that needed no approval.
  // A no to sending something out also covers the harder-to-undo version (push → force push).
  if (decision.kind !== "confirm") return decision;
  const declined = state.declined?.has(category) || (category === "destructive" && state.declined?.has("outward"));
  return declined ? { kind: "deny", category, reason: `${describe(name, input)} (George already said no to this kind of action this turn)` } : decision;
}

function confirmOrAllow(
  name: string,
  input: Record<string, unknown>,
  category: ActionCategory,
  state: ToolPolicyState,
  level: AutonomyLevel,
): ToolDecision {
  const action = describe(name, input);
  if (category === "destructive") return { kind: "confirm", category, reason: `${action} (can't be undone)` };
  if (category === "outward") return { kind: "confirm", category, reason: `${action} (leaves this machine)` };
  // A Mail draft opens on his screen; he says yes to it first, whatever the turn read.
  if (name === "mac_mail_draft") return { kind: "confirm", category, reason: `${action} (opens in Mail, unsent)` };
  // Local, reversible work runs on its own unless George chose "ask".
  if (level === "ask") return { kind: "confirm", category, reason: action };
  const steerable = name === "bash" || (name === "mac" && input.action === "applescript") || name === "schedule" || (name === "flyd" && input.action === "noticed");
  if (state.tainted && steerable) {
    return { kind: "confirm", category, reason: `${action} (web content was read this turn)` };
  }
  return { kind: "allow" };
}
