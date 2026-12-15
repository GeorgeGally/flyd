import { resolvePerson } from "../people/people.js";
import { peopleView, refreshPeopleSources } from "../council/librarian.js";

/**
 * `flyd people`: how many people Flyd can name from George's own memory, profile and projects,
 * counted on his Mac. `flyd people <name>` shows what it holds about one of them. The Librarian
 * keeps the letters read; nothing leaves the machine.
 */
export async function runPeopleCommand(name?: string): Promise<void> {
  await refreshPeopleSources();
  const view = peopleView();
  if (name?.trim()) {
    const found = resolvePerson(name, view);
    if (found.kind === "none") { console.log(`Nobody on record matches "${name}".`); return; }
    if (found.kind === "many") { console.log(`"${found.name}" could be ${found.candidates.map((candidate) => candidate.name).join(" or ")}. Use a full name.`); return; }
    const person = found.person;
    console.log([
      person.name + (person.aliases.length ? ` (also ${person.aliases.join(", ")})` : ""),
      "How you know each other: " + (person.relation ?? "not recorded"),
      "Open loops:" + (person.openLoops.length ? "" : " none on record"),
      ...person.openLoops.map((loop) => `  - ${loop.text} (noted ${loop.date}${loop.stale ? ", not re-confirmed since" : ""})`),
      "Notes:" + (person.notes.length ? "" : " none"),
      ...person.notes.map((note) => `  - ${note.text} (${note.provenance}${note.date ? ", " + note.date : ""}${note.matchedBy === "first-name" ? ", matched on first name" : ""})`),
      ...(person.objectives.length ? ["Work under way:", ...person.objectives.map((objective) => `  - ${objective.words} (${objective.status})`)] : []),
      ...(person.projects.length ? ["Projects together: " + person.projects.map((project) => project.name).join(", ")] : []),
    ].join("\n"));
    return;
  }
  const count = view.inventory;
  const withLoops = view.people.filter((person) => person.openLoops.length).length;
  const unverified = view.people.reduce((sum, person) => sum + person.notes.filter((note) => note.provenance === "saved note, unverified").length, 0);
  const notes = view.people.reduce((sum, person) => sum + person.notes.length, 0);
  console.log([
    "Flyd People: read from what is already known",
    `People Flyd can name: ${view.people.length}`,
    `  with a commitment on record: ${withLoops}`,
    `  with a project together: ${view.people.filter((person) => person.projects.length).length}`,
    `Read: ${count.memoryPeopleEntries} People notes, ${count.profilePeopleLines} profile lines, ${count.projectPeople} names on projects, ${count.commitments} commitments`,
    `Lines about one named person: ${count.attributed}; lines that name nobody at their start: ${count.unattributed}`,
    `Notes with no original behind them ("saved note, unverified"): ${unverified} of ${notes}`,
    `First names shared by more than one person: ${view.unresolved.length ? view.unresolved.map((item) => item.name).join(", ") : "none"}`,
    `Hidden by you: ${view.hidden.length}`,
    ...(view.people.length ? ["", ...view.people.map((person) => `- ${person.name}${person.relation ? " — " + person.relation : ""}`)] : ["", "Nobody yet. Flyd picks people up as you talk about them."]),
  ].join("\n"));
}
