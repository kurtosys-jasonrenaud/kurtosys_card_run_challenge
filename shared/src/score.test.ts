import { describe, expect, it } from "vitest";
import type { Draws } from "./rules.ts";
import { type Entry, type Person, rank, scorePerson, streak } from "./score.ts";

// Week 2 of the challenge: Mon 11 Jan to Sun 17 Jan 2027.
const draws: Draws = {
  "2027-01-11": "4S", // Tue 12: 2 km half deck
  "2027-01-12": "6H", // Wed 13: 3 km
  "2027-01-13": "JK1", // Thu 14: rest
  "2027-01-14": "KD", // Fri 15: any
  "2027-01-15": "5C", // Sat 16 and Sun 17: 5 km
};

const person = (entries: Entry[], extra: Partial<Person> = {}): Person => ({
  defaultLevel: "half",
  levels: {},
  entries,
  ...extra,
});
const run = (date: string, km: number, min = 0): Entry => ({ date, km, min });
const statuses = (p: Person, today: string) =>
  Object.fromEntries(scorePerson(p, draws, today).targets.map((t) => [t.drawDate, t.status]));

describe("scorePerson", () => {
  it("marks a target met on the day", () => {
    const result = scorePerson(person([run("2027-01-12", 2.1)]), draws, "2027-01-12");
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0]!.status).toBe("met");
    expect(result.completed).toBe(1);
  });

  it("allows 2% for GPS error", () => {
    expect(statuses(person([run("2027-01-12", 1.96)]), "2027-01-12")["2027-01-11"]).toBe("met");
    expect(statuses(person([run("2027-01-12", 1.95)]), "2027-01-12")["2027-01-11"]).toBe("open");
  });

  it("adds up several runs on one day", () => {
    expect(statuses(person([run("2027-01-12", 1), run("2027-01-12", 1)]), "2027-01-12")["2027-01-11"]).toBe(
      "met",
    );
  });

  it("shows open, then short or miss once the window closes", () => {
    expect(statuses(person([]), "2027-01-12")["2027-01-11"]).toBe("open");
    expect(statuses(person([]), "2027-01-13")["2027-01-11"]).toBe("open");
    expect(statuses(person([]), "2027-01-14")["2027-01-11"]).toBe("miss");
    expect(statuses(person([run("2027-01-12", 1)]), "2027-01-14")["2027-01-11"]).toBe("short");
  });

  it("uses extra distance to catch up an earlier missed target", () => {
    const p = person([run("2027-01-13", 5)]); // Tue missed, 5 km on Wed (needs 3)
    const s = statuses(p, "2027-01-15");
    expect(s["2027-01-11"]).toBe("caught-up");
    expect(s["2027-01-12"]).toBe("met");
    expect(scorePerson(p, draws, "2027-01-15").completed).toBe(2);
  });

  it("counts rest-day runs as catch-up only", () => {
    const s = statuses(person([run("2027-01-14", 2)]), "2027-01-15");
    expect(s["2027-01-13"]).toBe("rest");
    expect(s["2027-01-11"]).toBe("caught-up");
  });

  it("never fills a later target in advance", () => {
    const s = statuses(person([run("2027-01-12", 10)]), "2027-01-13");
    expect(s["2027-01-11"]).toBe("met");
    expect(s["2027-01-12"]).toBe("open");
  });

  it("counts a weekend as one target, run on one day or split", () => {
    const split = scorePerson(person([run("2027-01-16", 2), run("2027-01-17", 3)]), draws, "2027-01-17");
    expect(split.targets.find((t) => t.drawDate === "2027-01-15")!.status).toBe("met");
    expect(split.targets.find((t) => t.drawDate === "2027-01-15")!.target).toEqual({
      kind: "fixed",
      unit: "km",
      amount: 5,
    });
  });

  it("completes a King with any distance", () => {
    expect(statuses(person([run("2027-01-15", 0.3)]), "2027-01-15")["2027-01-14"]).toBe("met");
  });

  it("does not count Jokers for or against anyone", () => {
    const result = scorePerson(person([]), draws, "2027-01-20");
    expect(result.targets.find((t) => t.status === "rest")!.drawDate).toBe("2027-01-13");
    expect(result.targets.filter((t) => t.status === "miss")).toHaveLength(4);
  });

  it("uses minutes for walk or jog, and keeps units apart for catch-up", () => {
    const walker = person([run("2027-01-12", 0, 12)], { defaultLevel: "walk" });
    expect(statuses(walker, "2027-01-12")["2027-01-11"]).toBe("met"); // 4 x 3 = 12 min

    // Walk level on Tue (missed), then a long km run on Wed: km cannot catch up minutes.
    const mixed = person([run("2027-01-13", 10, 60)], { levels: { "2027-01-11": "walk" } });
    expect(statuses(mixed, "2027-01-15")["2027-01-11"]).toBe("miss");
  });

  it("uses the level chosen for each target", () => {
    const full = person([run("2027-01-12", 3)], { levels: { "2027-01-11": "full" } });
    expect(statuses(full, "2027-01-12")["2027-01-11"]).toBe("open"); // needs 4 km
  });

  it("ignores runs outside the challenge and in the future", () => {
    const result = scorePerson(person([run("2026-12-30", 50), run("2027-01-20", 50)]), draws, "2027-01-14");
    expect(result.completed).toBe(0);
    expect(result.totalKm).toBe(0);
  });
});

describe("rank", () => {
  it("shares ranks on ties and skips the next rank", () => {
    const ranked = rank([
      { name: "Cara", completed: 3 },
      { name: "Ben", completed: 5 },
      { name: "Ama", completed: 5 },
      { name: "Dee", completed: 0 },
    ]);
    expect(ranked.map((r) => [r.name, r.rank])).toEqual([
      ["Ama", 1],
      ["Ben", 1],
      ["Cara", 3],
      ["Dee", 4],
    ]);
  });
});

describe("streak", () => {
  it("counts back from the latest target, skipping open and rest, stopping at a miss", () => {
    expect(streak({})).toBe(0);
    expect(streak({ a: "met", b: "miss", c: "met", d: "rest", e: "caught-up", f: "open" })).toBe(2);
    expect(streak({ a: "met", b: "met", c: "short" })).toBe(0);
  });
});
