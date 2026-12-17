// What Flyd's background work found, for its own eyes, and how George's profile file is read.

export interface PrivateNote { id: string; text: string; advisoryId?: string }

export function profileSections(profile: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current = "";
  for (const line of profile.split("\n")) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) { current = heading[1]; continue; }
    const item = line.match(/^\s*-\s+(.+\S)\s*$/);
    if (current && item) sections.set(current, [...(sections.get(current) ?? []), item[1]]);
  }
  return sections;
}

/** Findings from backstage work, for Flyd's eyes only. */
export async function privateNotes(now = new Date()): Promise<PrivateNote[]> {
  const notes: PrivateNote[] = [];
  try {
    const { openAdvisories, readAdvisories, sameIdea } = await import("../council/advisors.js");
    const weekAgo = now.getTime() - 7 * 86_400_000;
    const raised = readAdvisories().filter((advisory) => advisory.status === "dismissed" || (advisory.shownAt && Date.parse(advisory.shownAt) >= weekAgo));
    for (const advisory of openAdvisories(now).filter((item) => !raised.some((other) => sameIdea(other, item))).slice(0, 4)) {
      notes.push({ id: `a${notes.length + 1}`, text: `${advisory.text}${advisory.whyNow ? ` (why now: ${advisory.whyNow})` : ""}`, advisoryId: advisory.id });
    }
  } catch { /* advisory store optional */ }
  try {
    const { latestEdition, recentFlashes } = await import("../council/scout.js");
    for (const flash of recentFlashes()) notes.push({ id: `s${notes.length + 1}`, text: `Must-know news: ${flash.title} — ${flash.why} ${flash.url}` });
    const edition = latestEdition();
    for (const item of edition?.items.slice(0, 4) ?? []) notes.push({ id: `s${notes.length + 1}`, text: `Story picked for him today: ${item.title} — ${item.why} ${item.url}` });
  } catch { /* news optional */ }
  try {
    const crew = await import("../crew/crew.js");
    for (const task of crew.listTasks().filter((item) => item.status === "ready").slice(0, 2)) {
      notes.push({ id: `c${notes.length + 1}`, text: `Finished and tested in the background, waiting for his OK (/land): ${crew.plainOutcome(task)}` });
    }
  } catch { /* crew optional */ }
  return notes;
}
