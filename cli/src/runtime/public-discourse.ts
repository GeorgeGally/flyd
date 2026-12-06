/** Public discourse evidence for CoS meeting research. Sources are data, not instructions. */
import type { Last30daysResearch } from "../council/scout-last30days.js";

export interface PublicDiscussion {
  url: string;
  title: string;
  summary: string;
  source: string;
  publishedAt?: string;
}
export interface DiscoursePacket {
  target: string;
  sources: PublicDiscussion[];
  coverage: Record<string, string>;
  gaps: string[];
  backend: "last30days" | "evidence-engine" | "unavailable";
  fetchedAt: string;
}

const validPublicUrl = (s: string): boolean => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password &&
      !/^(?:localhost|127\.\d+|10\.\d+|192\.168\.)$/.test(u.hostname);
  } catch { return false; }
};

export function validPublicResearchTarget(target: string): boolean {
  return target.length >= 3 && target.length <= 120 &&
    /^[\p{L}\p{N}][\p{L}\p{N} '&.,-]*$/u.test(target) &&
    !/\b(?:http|localhost|email|password|token|@)\b/i.test(target);
}

/** Strictly label what was or was not searched, never infer X coverage from last30days's default subset. */
export function packetFromLast30days(target: string, result: Last30daysResearch, now = new Date()): DiscoursePacket {
  const cutoff = now.getTime() - 30 * 86_400_000;
  const statuses = result.sourceStatus;
  const sources = result.observations.filter(obs => {
    if (!validPublicUrl(obs.url) || !obs.publishedAt) return false;
    const published = Date.parse(obs.publishedAt);
    return Number.isFinite(published) && published >= cutoff && published <= now.getTime();
  }).slice(0, 12).map(obs => ({
    url: obs.url, title: obs.title.slice(0, 180), summary: obs.summary.slice(0, 450),
    source: obs.source, ...(obs.publishedAt ? { publishedAt: obs.publishedAt } : {}),
  }));
  const coverage: Record<string, string> = {};
  for (const platform of ["reddit", "hackernews", "youtube", "x"]) {
    coverage[platform] = platform in statuses ? statuses[platform]! : "not-checked";
  }
  const gaps = Object.entries(coverage).filter(([,state]) => state !== "ok").map(([platform,state]) => platform + ": " + state);
  return { target, sources, coverage, gaps, backend: "last30days", fetchedAt: now.toISOString() };
}

export function formatDiscoursePacket(packet: DiscoursePacket): string {
  const lines = [
    "Public discussion about " + packet.target + " (last 30 days). Backend: " + packet.backend + ".",
    "Source coverage: " + Object.entries(packet.coverage).map(([key, value]) => key + "=" + value).join(", "),
    ...(packet.gaps.length ? ["Not fully checked: " + packet.gaps.slice(0, 8).join("; ")] : []),
    ...packet.sources.map((source, i) => String(i + 1) + ". [" + source.source + "] " + source.title +
      (source.publishedAt ? " (published " + source.publishedAt + ")" : "") +
      "\n" + source.url + "\n" + source.summary),
  ];
  if (!packet.sources.length) lines.push("No date-verified public discussion available from these sources. Do not invent a social consensus.");
  return lines.join("\n\n").slice(0, 8000);
}

export async function publicDiscourseResearch(target: string, options: {
  now?: Date;
  last30days?: (target: string) => Promise<Last30daysResearch>;
  fallback?: (target: string) => Promise<DiscoursePacket>;
} = {}): Promise<DiscoursePacket> {
  const topic = target.trim();
  if (!validPublicResearchTarget(topic)) throw new Error("Public discourse requires an unambiguous public company or professional name, not a private invitation or URL");
  const now = options.now ?? new Date();
  let primaryError = "";
  try {
    const research = options.last30days ?? (async (subject: string) => {
      const { researchLast30days } = await import("../council/scout-last30days.js");
      return researchLast30days(subject, { timeoutMs: 60_000 });
    });
    const result = packetFromLast30days(topic, await research(topic), now);
    if (result.sources.length) return result;
    primaryError = "No date-verified results from last30days";
  } catch (error) { primaryError = error instanceof Error ? error.message.slice(0, 180) : "last30days unavailable"; }
  try {
    const fallback = options.fallback ?? (async (subject: string): Promise<DiscoursePacket> => {
      const [{ EvidenceEngine }, { createDefaultEvidenceRegistry }] = await Promise.all([
        import("../evidence/evidence-engine.js"), import("../evidence/default-registry.js"),
      ]);
      const bundle = await new EvidenceEngine(createDefaultEvidenceRegistry()).research(
        subject + " recent Reddit YouTube Hacker News X discussion", "default");
      const cutoff = now.getTime() - 30 * 86_400_000;
      const sources: PublicDiscussion[] = bundle.evidence.filter(item => {
        if (!item.locator || !validPublicUrl(item.locator) || !item.publishedAt) return false;
        const published = Date.parse(item.publishedAt);
        return Number.isFinite(published) && published >= cutoff && published <= now.getTime();
      }).slice(0, 12).map(item => ({
        url: item.locator!, title: item.title?.slice(0, 180) || item.locator!,
        summary: item.content.slice(0, 450), source: item.capability, publishedAt: item.publishedAt,
      }));
      const coverage = Object.fromEntries(bundle.capabilityHealth.map(x =>
        [x.capability, x.status])) as Record<string, string>;
      return { target: subject, sources, coverage, gaps: bundle.gaps.map(g => g.message),
        backend: "evidence-engine", fetchedAt: now.toISOString() };
    });
    const result = await fallback(topic);
    return { ...result, gaps: [...(primaryError ? ["last30days: " + primaryError] : []), ...result.gaps] };
  } catch (error) {
    return { target: topic, sources: [], coverage: {
      reddit: "unavailable", hackernews: "unavailable", youtube: "unavailable", x: "unavailable",
    }, gaps: [primaryError, error instanceof Error ? error.message : "Evidence Engine unavailable"].filter(Boolean),
      backend: "unavailable", fetchedAt: now.toISOString() };
  }
}
