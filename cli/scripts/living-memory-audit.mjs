#!/usr/bin/env node
/**
 * Flyd Living Memory / R0 — read-only, local coverage inventory.
 *
 * Does not read mailbox messages, contact secrets, file contents outside
 * MEMORY.md and USER.md for the optional name-presence signal, or call any
 * network/provider/model API. Prints no filenames, messages, email addresses
 * or names from personal stores.
 *
 * Usage: node cli/scripts/living-memory-audit.mjs [--person Manolis] [--json]
 * Environment: FLYD_DIR (default ~/.flyd), FLYD_ASKS_DIR, FM_HOME.
 */
import { existsSync, readdirSync, readFileSync, statSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";

const args = process.argv.slice(2);
const json = args.includes("--json");
const at = args.indexOf("--person");
if (at >= 0 && (!args[at + 1] || args[at + 1].startsWith("--"))) {
  console.error("--person requires a name");
  process.exit(2);
}
const person = at >= 0 ? args[at + 1].trim() : "";
const base = process.env.FLYD_DIR?.trim() || join(homedir(), ".flyd");
const asks = process.env.FLYD_ASKS_DIR?.trim() || join(base, "view", "asks");
const inbox = process.env.FM_HOME?.trim() ? join(process.env.FM_HOME, "data", "inbox-files") : null;
const targets = [
  { id: "raw_captures", root: join(base, "raw") },
  { id: "wiki_pages", root: join(base, "wiki") },
  { id: "chat_uploaded_documents", root: join(asks, "files") },
  { id: "firstmate_uploaded_documents", root: inbox },
];
const documentTypes = new Set([".pdf", ".doc", ".docx", ".rtf", ".odt", ".txt", ".md", ".markdown", ".csv", ".tsv", ".xls", ".xlsx", ".ppt", ".pptx", ".json", ".html"]);
function inventory(root) {
  if (!root) return { status: "path_unknown", count: null };
  if (!existsSync(root)) return { status: "not_found", count: 0, bytes: 0, formats: {} };
  const formats = {}, counts = { count: 0, bytes: 0, documents: 0, markdown: 0, unreadable: 0 };
  const pending = [root];
  const visited = new Set();
  while (pending.length) {
    const dir = pending.pop();
    let canonical;
    try { canonical = realpathSync(dir); } catch { counts.unreadable++; continue; }
    if (visited.has(canonical)) continue;
    visited.add(canonical);
    let children;
    try { children = readdirSync(dir, { withFileTypes: true }); } catch { counts.unreadable++; continue; }
    for (const child of children) {
      // Never traverse symlinks: scanning linked external drives is surprising
      // and can disclose private files outside Flyd's explicit home.
      if (child.isSymbolicLink()) continue;
      const path = join(dir, child.name);
      if (child.isDirectory()) {
        if (!child.name.startsWith(".")) pending.push(path);
        continue;
      }
      if (!child.isFile()) continue;
      let info;
      try { info = statSync(path); } catch { counts.unreadable++; continue; }
      const ext = extname(child.name).toLowerCase() || "(none)";
      counts.count++;
      counts.bytes += info.size;
      counts.markdown += ext === ".md" ? 1 : 0;
      counts.documents += documentTypes.has(ext) ? 1 : 0;
      formats[ext] = (formats[ext] || 0) + 1;
    }
  }
  return { status: "enumerated_not_verified_indexed", ...counts, formats };
}
// Static Node import used to stay compatible with the shipped ESM CLI.

function present(path) { return existsSync(path); }
function safeRead(path, max = 2_000_000) {
  try {
    if (!existsSync(path) || statSync(path).size > max) return null;
    return readFileSync(path, "utf8");
  } catch { return null; }
}
function sectionCount(markdown, name) {
  if (markdown === null) return null;
  const header = new RegExp("^##\\s+" + name + "\\s*$", "im");
  const match = header.exec(markdown);
  if (!match) return 0;
  const rest = markdown.slice(match.index + match[0].length).split(/^##\\s+/m)[0];
  return rest.split("\\n").filter(line => /^-\\s+/.test(line)).length;
}
function personSignal(markdown, name) {
  if (!name || markdown === null) return "not_checked";
  // Do not display matching personal passages; a name alone is only a hint.
  return markdown.toLocaleLowerCase().includes(name.toLocaleLowerCase()) ? "name_mentioned_unverified" : "not_mentioned_in_file";
}
function accountsMetadata() {
  const root = process.env.FLYD_CONNECTOR_DIR?.trim() || join(homedir(), ".flyd", "connectors");
  const data = safeRead(join(root, "accounts.json"));
  if (data === null) return { state: "not_readable_or_not_connected", count: null };
  try {
    const rows = JSON.parse(data);
    if (!Array.isArray(rows)) return { state: "invalid", count: null };
    return { state: "configured_not_tested", count: rows.length, providers: rows.reduce((map, item) => {
      const provider = item?.provider === "google" ? "google" : item?.provider === "dreamhost" ? "dreamhost" : "other";
      map[provider] = (map[provider] || 0) + 1;
      return map;
    }, {}) };
  } catch { return { state: "invalid", count: null }; }
}
const memory = safeRead(join(base, "MEMORY.md"));
const profile = safeRead(join(base, "USER.md"));
const data = {
  schema: "flyd.living-memory.coverage.v1",
  audit: "local_read_only",
  runAt: new Date().toISOString(),
  sources: Object.fromEntries(targets.map(t => [t.id, inventory(t.root)])),
  state: {
    memory: { exists: present(join(base, "MEMORY.md")), peopleEntries: sectionCount(memory, "People"), commitmentEntries: sectionCount(memory, "Commitments") },
    profile: { exists: present(join(base, "USER.md")), peopleEntries: sectionCount(profile, "People") },
    peopleIdentityCorrections: { exists: present(join(base, "people.json")), contents: "not_scanned" },
    wikiIndex: { exists: present(join(base, "wiki", "index.md")), indexedCount: "unknown_without_index_query" },
    qmd: { exists: present(join(base, "cache", "qmd", "index.sqlite")), indexedCount: "unknown_without_index_query" },
    chatgptImports: { indexedTurns: "unknown_without_event_query", attachmentBytes: "not_imported_by_chatgpt_export_path" },
    mail: accountsMetadata(),
    googleCalendar: { providerHealth: "not_tested", meetingVisibility: "not_tested", attendeeIngestion: "not_implemented_in_current_connector" },
  },
  personCheck: person ? {
    requested: true,
    memory: personSignal(memory, person),
    profile: personSignal(profile, person),
    calendar: "not_checked_no_provider_request",
    email: "not_checked_no_provider_request",
    identity: "not_confirmed",
  } : { requested: false },
  interpretation: {
    retainedFilesAreNotIndexedFacts: true,
    scannedFilesHaveNotBeenParsedOrInspected: true,
    missingRootDoesNotProveOriginalWasNeverUploaded: true,
    sourceCountsMayOverlap: true,
    actualKnowledgeCoverage: "not_established",
  },
};
if (json) console.log(JSON.stringify(data, null, 2));
else {
  console.log("Flyd Living Memory — read-only local inventory");
  for (const [id, result] of Object.entries(data.sources)) console.log(id + ": " + result.status + ", files=" + String(result.count));
  console.log("MEMORY People entries:", String(data.state.memory.peopleEntries));
  console.log("MEMORY commitments:", String(data.state.memory.commitmentEntries));
  console.log("USER People entries:", String(data.state.profile.peopleEntries));
  console.log("Configured mail accounts:", String(data.state.mail.count));
  console.log("QMD database exists:", String(data.state.qmd.exists));
  if (person) console.log("Requested person presence in memory/profile:", data.personCheck.memory + " / " + data.personCheck.profile);
  console.log("Not verified: live Google Calendar, mailbox archive, file extraction/index contents, recovered historical originals.");
  console.log("No content or account credentials were sent anywhere.");
}
