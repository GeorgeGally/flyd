import { afterEach, describe, expect, it } from "vitest";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { INITIATIVE_CURATED_CONTRACT, SourceContractRegistry } from "../../intelligence/sensors/source-contracts.js";
import type { StoredEvent } from "../../intelligence/event-store.js";
import {
  initiativeReviews, initiativeOutcomeProjection, recordInitiativeReview,
  summarizeInitiativeOutcomes, projectInitiativeQuietUntil, originScoreBar,
} from "../initiative/outcomes.js";

const baseNow = new Date("2026-11-23T12:00:00Z");
const candidateId = "c".repeat(24);
const dirs: string[] = [];
afterEach(() => { dirs.forEach(p => rmSync(p, { recursive: true, force: true })); dirs.length = 0; });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "flyd-outcomes-")); dirs.push(dir);
  const store = new IntelligenceEventStore({ path: join(dir, "intelligence.sqlite") });
  const registry = new SourceContractRegistry({ path: join(dir, "consents.json") });
  registry.register(INITIATIVE_CURATED_CONTRACT);
  registry.setStatus(INITIATIVE_CURATED_CONTRACT.sourceId, "enabled");
  const activityPath = join(dir, "activity", "records.jsonl");
  mkdirSync(dirname(activityPath), { recursive: true });
  const evidence = store.append({
    pathKind: "executive", kind: "inferred_belief", sourceId: INITIATIVE_CURATED_CONTRACT.sourceId,
    consent: { grantedAt: baseNow.toISOString(), scopes: [INITIATIVE_CURATED_CONTRACT.sourceId] },
    retentionClass: "local_default", payloadClassification: "personal",
    provenance: "test:research", idempotencyKey: "test:research:" + candidateId,
    payload: {
      type: "investigation", candidate_id: candidateId, epistemic_status: "source_confirmed",
      research_calls: 1, sources: [{ id: "project:visual", scope: "local_operational",
        revision: "current", evidenceRef: "project:visual" }],
    },
  })!;
  const card = { key: "initiative:research:" + candidateId + ":current",
    kind: "noted", state: "done", title: "Public research", at: baseNow.toISOString() };
  appendFileSync(activityPath, JSON.stringify(card) + "\n");
  return { dir, store, registry, activityPath, evidence };
}

describe("initiative learning truth", () => {
  it("a prepared source-backed insight can receive explicit reviews, but this is never verified impact", () => {
    const { store, registry, activityPath } = fixture();
    try {
      const common = { store, registry, candidateId, now: baseNow, activityPath,
        currentSources: () => true };
      expect(recordInitiativeReview({ ...common, verdict: "helpful" })).toBe("recorded");
      expect(recordInitiativeReview({ ...common, verdict: "helpful" })).toBe("already_recorded");
      const projection = summarizeInitiativeOutcomes(store.readSourcePage("initiative.curated", { limit: 100 }));
      expect(projection).toMatchObject({
        candidatesWithResearch: 1, independentlyCorroboratedPublicTopics: 1,
        explicitHelpfulReviews: 1, verifiedExternalImpact: 0, unknownExternalImpact: 1,
      });
      expect(recordInitiativeReview({ ...common, verdict: "not_helpful" })).toBe("recorded");
      const events = store.readSourcePage("initiative.curated", { limit: 100 });
      expect(initiativeReviews(events).get(candidateId)?.verdict).toBe("not_helpful");
      const items = initiativeOutcomeProjection(events);
      expect(items[0]).toMatchObject({ reviewed: "not_helpful", verifiedExternalImpact: false, delivery: "unknown" });
    } finally { store.close(); }
  });

  it("no consent, missing artifact or revoked parent denies review, rather than fabricating a vote", () => {
    const { store, registry, activityPath } = fixture();
    try {
      const data = { store, registry, candidateId, verdict: "helpful" as const,
        now: baseNow, activityPath, currentSources: () => true };
      expect(recordInitiativeReview({ ...data, currentSources: () => false })).toBe("not_eligible");
      expect(recordInitiativeReview({ ...data, activityPath: join(dirname(activityPath), "missing.jsonl") })).toBe("not_eligible");
      registry.setStatus(INITIATIVE_CURATED_CONTRACT.sourceId, "revoked");
      expect(recordInitiativeReview(data)).toBe("not_eligible");
    } finally { store.close(); }
  });

  it("three separate explicitly negative project reviews quiet only that project for seven days", () => {
    const { store } = fixture();
    try {
      for (let i = 0; i < 3; i++) store.append({
        pathKind: "interface", kind: "observation", sourceId: "initiative.curated",
        consent: { grantedAt: new Date().toISOString(), scopes: ["initiative.curated"] },
        retentionClass: "local_default", payloadClassification: "operational",
        provenance: "test:explicit-user-review", idempotencyKey: "manual-negative:" + i,
        payload: {
          type: "initiative_review", candidate_id: String(i).repeat(24),
          verdict: "not_helpful", effect: "unknown",
          source_keys: ["project:visual"],
          sources: [{ id: "project:visual", scope: "local_operational",
            revision: "current", evidenceRef: "project:visual" }],
        },
      });
      const events = store.readSource("initiative.curated");
      const tomorrow = new Date(Date.now() + 1_000);
      expect(projectInitiativeQuietUntil(events, "visual", tomorrow)).not.toBeNull();
      expect(projectInitiativeQuietUntil(events, "another", tomorrow)).toBeNull();
      expect(projectInitiativeQuietUntil(events, "visual", new Date(Date.now() + 8 * 86_400_000))).toBeNull();
      expect(summarizeInitiativeOutcomes(events).verifiedExternalImpact).toBe(0);
    } finally { store.close(); }
  });

  it("user feedback is erased with the initiative source, and a newly consented generation does not revive it", () => {
    const { store, registry, activityPath } = fixture();
    try {
      const data = { store, registry, candidateId, verdict: "helpful" as const,
        now: baseNow, activityPath, currentSources: () => true };
      expect(recordInitiativeReview(data)).toBe("recorded");
      store.eraseSource("initiative.curated");
      expect(initiativeReviews(store.readSource("initiative.curated")).size).toBe(0);
      expect(JSON.stringify(store.readSource("initiative.curated"))).not.toContain('"helpful"');
      store.renewSource("initiative.curated");
      registry.setStatus("initiative.curated", "enabled");
      // The required source-backed result is gone, so an old card cannot
      // trigger a second review or resurrect feedback.
      expect(recordInitiativeReview(data)).toBe("not_eligible");
    } finally { store.close(); }
  });
});

describe("origin score bar learned from explicit reviews", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const id = (n: number) => String(n).repeat(24);
  let sequence = 0;
  const proposed = (n: number, origin: string): StoredEvent => ({ sequence: ++sequence, id: "p" + n, schemaVersion: 1, kind: "proposed_action", sourceId: "initiative.curated",
    capturedAt: "2026-12-02T00:00:00Z", consentJson: "{}", retentionClass: "local_default", provenance: "t", idempotencyKey: "p" + n, causationIds: [], evidenceRefs: [],
    payloadDomain: "operational", payload: { candidate_id: id(n), origin }, redacted: false, erased: false });
  const review = (n: number, verdict: string, at: string): StoredEvent => ({ ...proposed(n, "x"), kind: "observation", id: "r" + sequence, idempotencyKey: "r" + sequence,
    capturedAt: at, payload: { type: "initiative_review", candidate_id: id(n), verdict, effect: "unknown" } });

  it("is the base bar with no reviews, and ignoring a card changes nothing", () => {
    expect(originScoreBar([proposed(1, "council")], "council", now)).toEqual({ bar: 0.3, raisedBy: 0 });
  });
  it("raises the bar one step per not-helpful review of that kind, capped, and leaves other kinds alone", () => {
    const events = [1, 2, 3, 4].flatMap((n) => [proposed(n, "council"), review(n, "not_helpful", "2026-12-02T01:00:0" + n + "Z")]);
    expect(originScoreBar(events.slice(0, 4), "council", now)).toEqual({ bar: 0.5, raisedBy: 0.2 });
    expect(originScoreBar(events, "council", now)).toEqual({ bar: 0.6, raisedBy: 0.3 });
    expect(originScoreBar(events, "scout", now)).toEqual({ bar: 0.3, raisedBy: 0 });
  });
  it("is reversed by a later helpful review and forgets reviews older than thirty days", () => {
    const events = [1, 2].flatMap((n) => [proposed(n, "scout"), review(n, "not_helpful", "2026-12-02T01:00:0" + n + "Z")]);
    expect(originScoreBar(events, "scout", now).raisedBy).toBe(0.2);
    expect(originScoreBar([...events, proposed(3, "scout"), review(3, "helpful", "2026-12-02T02:00:00Z")], "scout", now).raisedBy).toBe(0);
    expect(originScoreBar(events, "scout", new Date("2027-02-01T00:00:00Z")).raisedBy).toBe(0);
  });
});
