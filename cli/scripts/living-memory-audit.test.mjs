import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const script = resolve("scripts/living-memory-audit.mjs");
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "flyd-audit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = (...parts) => join(root, ...parts);
  mkdirSync(dir("raw"), { recursive: true });
  mkdirSync(dir("wiki"), { recursive: true });
  mkdirSync(dir("view", "asks", "files", "ask-1"), { recursive: true });
  mkdirSync(dir("connectors"), { recursive: true });
  writeFileSync(dir("MEMORY.md"), "# Flyd\n## People\n- Manolis is collaborator\n- Sarah is friend\n## Commitments\n- Review proposal\n");
  writeFileSync(dir("USER.md"), "## People\n- Manolis and studio\n");
  writeFileSync(dir("raw", "old-note.md"), "historical");
  writeFileSync(dir("wiki", "index.md"), "# index");
  writeFileSync(dir("view", "asks", "files", "ask-1", "portfolio.pdf"), "%PDF-1.7");
  writeFileSync(dir("connectors", "accounts.json"), JSON.stringify([{ provider: "google", email: "private@example.test", id: "a" }]));
  return { root, dir };
}
function audit(root, ...args) {
  const result = spawnSync(process.execPath, [script, "--json", ...args], {
    encoding: "utf8", env: { ...process.env, FLYD_DIR: root, FLYD_ASKS_DIR: join(root, "view", "asks"), FLYD_CONNECTOR_DIR: join(root, "connectors"), FM_HOME: join(root, "missing-fm") }
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
test("reports only coverage metadata, not emails or personal source text", t => {
  const { root } = fixture(t);
  const output = audit(root, "--person", "Manolis");
  assert.doesNotMatch(output, /private@example.test|Review proposal|Manolis is collaborator|portfolio.pdf/);
  const data = JSON.parse(output);
  assert.equal(data.state.memory.peopleEntries, 2);
  assert.equal(data.state.memory.commitmentEntries, 1);
  assert.equal(data.state.mail.count, 1);
  assert.equal(data.personCheck.memory, "name_mentioned_unverified");
  assert.equal(data.personCheck.calendar, "not_checked_no_provider_request");
  assert.equal(data.sources.chat_uploaded_documents.documents, 1);
  assert.equal(data.state.qmd.indexedCount, "unknown_without_index_query");
});
test("never traverses symlinked directories outside its roots", t => {
  const { root, dir } = fixture(t);
  mkdirSync(dir("secrets"));
  writeFileSync(dir("secrets", "secret.docx"), "do not scan");
  symlinkSync(dir("secrets"), dir("raw", "outside"), "dir");
  const data = JSON.parse(audit(root));
  assert.equal(data.sources.raw_captures.count, 1);
});
test("a missing source is not reported as indexed knowledge", t => {
  const { root } = fixture(t);
  const data = JSON.parse(audit(root));
  assert.equal(data.sources.firstmate_uploaded_documents.status, "not_found");
  assert.equal(data.interpretation.actualKnowledgeCoverage, "not_established");
});
