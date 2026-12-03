import { describe, expect, it } from "vitest";
import { bareOrganisation } from "../bare-organisation.js";
import { communicationManifestation, selectManifestation } from "../manifestation.js";
import { communicationIntent, manifestationPlan } from "../communication.js";
import { COMMUNICATION_QUESTION, comparisonContent, diagnosticContent } from "./fixtures/communication.js";

const uncalibrated = { calibrated: async () => false };
import type { Objective } from "../../command/cos/types.js";
import type { DomainRun } from "../../command/types.js";

const now = Date.parse("2026-12-03T12:00:00Z");
const objective = (id = "objective-1", overrides: Partial<Objective> = {}): Objective => ({
  id, revision: 1, createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z",
  origin: { surface: "chat" }, words: "private", flydNotes: "", contextRefs: [],
  status: "working", runs: [], reportIds: [], plan: [
    { key: "r1", team: "coding", outcome: "Build", doneWhen: [], state: "dispatched", attempt: 1, ref: `${id}-d`, validFor: 1 },
  ], ...overrides,
});
const domain = (id: string, overrides: Partial<DomainRun> = {}): DomainRun => ({
  id, request: { id, domain: "coding", originalMessage: "x", intendedOutcome: "Build", doneWhen: [], createdAt: "2026-12-03T00:00:00Z", source: "chat" },
  owner: "FirstMate", status: "working", createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T11:00:00Z",
  transport: { kind: "firstmate", requestId: id }, ...overrides,
});

describe("selectManifestation", () => {
  it("is silent for an idle organisation", () => {
    const m = bareOrganisation([], [], now).manifestation;
    expect(m.renderer).toBe("none");
  });
  it("keeps routine work ambient and stable across state-only changes", () => {
    const a = bareOrganisation([objective()], [domain("objective-1-d")], now).manifestation;
    const b = bareOrganisation([objective()], [domain("objective-1-d", { updatedAt: "2026-12-03T11:30:00Z" })], now).manifestation;
    expect(a).toMatchObject({ renderer: "pele", attention: "ambient", freshness: "live" });
    expect(b.version).toBe(a.version);
    expect(b.semanticId).toBe(a.semanticId);
  });
  it("asks for a decision only when a run is blocked, and changes version when it does", () => {
    const calm = bareOrganisation([objective()], [domain("objective-1-d")], now).manifestation;
    const blocked = bareOrganisation([objective()], [domain("objective-1-d", { status: "needs_decision" })], now).manifestation;
    expect(blocked.attention).toBe("requires_decision");
    expect(blocked.version).not.toBe(calm.version);
  });
  it("marks a stale run as stale and worth inspecting, not as a decision", () => {
    const m = bareOrganisation([objective()], [domain("objective-1-d", { updatedAt: "2026-12-01T00:00:00Z" })], now).manifestation;
    expect(m).toMatchObject({ attention: "inspectable", freshness: "stale" });
  });
  it("changes version when new work appears", () => {
    const one = selectManifestation(bareOrganisation([objective()], [domain("objective-1-d")], now));
    const two = selectManifestation(bareOrganisation([objective(), objective("objective-2")], [domain("objective-1-d"), domain("objective-2-d")], now));
    expect(two.version).not.toBe(one.version);
  });
  it("is deterministic", () => {
    const org = bareOrganisation([objective()], [domain("objective-1-d")], now);
    expect(selectManifestation(org)).toEqual(selectManifestation(org));
  });
});

describe("communicationManifestation", () => {
  it("routes a causal answer to evidence and an options answer to comparison", async () => {
    const cause = diagnosticContent(), options = comparisonContent();
    const cp = manifestationPlan(cause, await communicationIntent(cause, COMMUNICATION_QUESTION, uncalibrated));
    const op = manifestationPlan(options, await communicationIntent(options, "Which fix should we use?", uncalibrated));
    const a = communicationManifestation(cp), b = communicationManifestation(op);
    expect(cause.object.kind).toBe(options.object.kind);
    expect(a.renderer).toBe("evidence");
    expect(b.renderer).toBe("comparison");
    expect(a.bindings).toEqual(cause.sources.map((source) => source.id));
    expect(a.semanticId).toBe(cause.object.id);
  });
});
