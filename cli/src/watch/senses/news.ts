// News matched to what he is making: when today's Scout edition has references that fit a creative project he is
// actively on, one fact, said as one "spotted" line at a check-in. It reads only the edition Scout already wrote and
// his project list: no calendar, no search, no model. The line is written here from the sourced references, so the
// watch never needs a model call for it (watch/tick.ts).

import { readProjects, type Project } from "../../council/projects.js";
import { latestEdition, type Edition } from "../../council/scout.js";
import { creativeCard } from "../../runtime/proactive-care.js";
import { flat, type Fact, type Sense, type SenseReading } from "../facts.js";

const clip = (text: string, max: number): string => { const line = flat(text); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

/** The one line he is told, from the references the card picked. Pure. */
export function spottedLine(project: string, stories: ReadonlyArray<{ title: string; url: string }>): string {
  const refs = stories.slice(0, 3).map((story) => `“${clip(story.title, 90)}” (${story.url})`).join("; ");
  return `Spotted for ${clip(project, 60)}: ${refs}.`;
}

/** Today's reference card as a watch fact, or none. Pure. */
export function newsFacts(projects: Project[], edition: Edition | null, now: Date): Fact[] {
  const card = creativeCard(projects, edition, now);
  if (!card?.stories?.length || !edition) return [];
  const project = card.title.replace(/^For /, "");
  const stories = card.stories.map((story) => ({ title: story.title, url: story.url }));
  return [{
    key: `news:${card.key}`, sense: "news", kind: "arrived", severity: 2, subject: clip(project, 60),
    since: new Date(`${edition.date}T00:00:00`).toISOString(),
    title: `References that fit ${clip(project, 60)}`,
    detail: card.stories.map((story) => `${story.title} (${story.source}): ${story.gist}`).join(" | "),
    evidenceRefs: stories.map((story) => story.url),
    data: { line: spottedLine(project, stories) },
  }];
}

export function newsSense(deps: { projects?: () => Project[]; edition?: () => Edition | null } = {}): Sense {
  return {
    id: "news",
    everyMs: 60 * 60_000,
    async read(cursor, now): Promise<SenseReading> {
      if (process.env.FLYD_PROACTIVE_CARE === "0") return { status: "ok", facts: [], cursor: null };
      const facts = newsFacts((deps.projects ?? readProjects)(), (deps.edition ?? latestEdition)(), now);
      return { status: "ok", facts, cursor: null };
    },
  };
}
