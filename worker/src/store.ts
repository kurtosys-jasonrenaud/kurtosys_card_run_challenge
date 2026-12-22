import type { Draws, Level } from "@card-run/shared/rules";
import type { Entry } from "@card-run/shared/score";

/**
 * KV layout. One value per person keeps writes from different people apart.
 *   cards            the office draws, { "2027-01-04": "7H" }
 *   person:<id>      a Person
 *   name:<lower>     person id, keeps display names unique
 *   recovery:<hash>  person id, for signing in with a recovery code
 */

export interface StoredEntry extends Entry {
  id: string;
  source: "manual" | "strava";
  /** Set for runs published from Strava. */
  activityId?: number;
}

export interface Person {
  id: string;
  name: string;
  defaultLevel: Level;
  levels: Record<string, Level>;
  entries: StoredEntry[];
  recoveryHash: string;
  tokenVersion: number;
  createdAt: string;
}

export const nameKey = (name: string) => `name:${name.toLowerCase()}`;
export const recoveryKey = (hash: string) => `recovery:${hash}`;

export const getDraws = async (kv: KVNamespace) => (await kv.get<Draws>("cards", "json")) ?? {};
export const putDraws = (kv: KVNamespace, draws: Draws) => kv.put("cards", JSON.stringify(draws));

export const getPerson = (kv: KVNamespace, id: string) => kv.get<Person>(`person:${id}`, "json");
export const putPerson = (kv: KVNamespace, person: Person) =>
  kv.put(`person:${person.id}`, JSON.stringify(person));

export async function deletePerson(kv: KVNamespace, person: Person) {
  await Promise.all([
    kv.delete(`person:${person.id}`),
    kv.delete(nameKey(person.name)),
    kv.delete(recoveryKey(person.recoveryHash)),
  ]);
}

// ponytail: reads every person for each leaderboard view (one KV read each). Fine for an office;
// add a short cache if it nears the free plan's 100,000 reads a day.
export async function listPeople(kv: KVNamespace): Promise<Person[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix: "person:", cursor });
    ids.push(...page.keys.map((k) => k.name.slice("person:".length)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const people = await Promise.all(ids.map((id) => getPerson(kv, id)));
  return people.filter((p): p is Person => p !== null);
}
