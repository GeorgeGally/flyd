import type { PeopleView, PersonSource } from "../people/people.js";

export interface MobilePerson {
  id: string; name: string; relation?: string;
  notes: Array<{ text: string; date?: string }>;
  open: Array<{ text: string; due?: string }>;
  projects: string[];
  /** Where they were found, in plain words. */
  from: PersonSource[];
  /** What his mail import wrote about them; unconfirmed until he keeps them on the Mac. */
  email?: { about: string[]; count: number; first?: string; last?: string; confirmed: boolean };
}
export interface MobilePeople { people: MobilePerson[] }

/** What the phone shows of People: no file paths, no addresses, no hidden names, nothing to correct. */
export function projectPeople(view: Pick<PeopleView, "people">): MobilePeople {
  return { people: view.people.map(person => ({
    id: person.id, name: person.name, ...(person.relation ? { relation: person.relation } : {}),
    notes: person.notes.map(({ text, date }) => ({ text, ...(date ? { date } : {}) })),
    open: person.openLoops.filter(loop => !loop.stale).map(({ text, due }) => ({ text, ...(due ? { due } : {}) })),
    projects: person.projects.map(project => project.name),
    from: person.from,
    ...(person.email ? { email: {
      about: person.email.about, count: person.email.count, confirmed: person.email.confirmed,
      ...(person.email.first ? { first: person.email.first } : {}), ...(person.email.last ? { last: person.email.last } : {}),
    } } : {}),
  })) };
}
/** The same read as the desktop's People tab: the Librarian's last read at once, refreshed behind it. */
export async function readMobilePeople(): Promise<MobilePeople> {
  const librarian = await import("../council/librarian.js");
  const stored = librarian.peopleLettersStored();
  const reading = librarian.refreshPeopleSources().catch(() => undefined);
  if (!stored) await Promise.race([reading, new Promise(resolve => setTimeout(resolve, 3000).unref())]);
  return projectPeople(librarian.peopleView());
}
