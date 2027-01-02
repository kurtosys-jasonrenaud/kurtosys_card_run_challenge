import { describe, expect, it } from "vitest";
import {
  type Card,
  type Draws,
  type Level,
  DECK,
  LEVELS,
  RANKS,
  SUITS,
  canLog,
  checkDraw,
  drawDateFor,
  drawDays,
  endDate,
  isDate,
  isDrawDay,
  localDate,
  logWindow,
  nextDrawDate,
  possibleCards,
  rankOf,
  runDays,
  startOfDay,
  targetFor,
} from "./rules.ts";

// The brief's weekday table: [full km, half km, walk minutes].
const TABLE: Record<string, [number, number, number]> = {
  A: [1, 0.5, 3],
  "2": [2, 1, 6],
  "3": [3, 1.5, 9],
  "4": [4, 2, 12],
  "5": [5, 2.5, 15],
  "6": [6, 3, 18],
  "7": [7, 3.5, 21],
  "8": [8, 4, 24],
  "9": [9, 4.5, 27],
  "10": [10, 5, 30],
  J: [5, 2.5, 15],
  Q: [5, 2.5, 15],
};

describe("deck", () => {
  it("has 54 unique cards including two Jokers", () => {
    expect(DECK).toHaveLength(54);
    expect(new Set(DECK).size).toBe(54);
    expect(DECK.filter((c) => rankOf(c) === "Joker")).toHaveLength(2);
  });
});

describe("targetFor", () => {
  const numbered = SUITS.flatMap((s) => Object.keys(TABLE).map((r) => `${r}${s}` as Card));
  for (const card of numbered) {
    LEVELS.forEach((level, i) => {
      const base = TABLE[rankOf(card)]![i]!;
      const unit = level === "walk" ? "min" : "km";
      it(`${card} ${level}: ${base} ${unit} on a weekday, ${base * 2} at the weekend`, () => {
        expect(targetFor(card, level, false)).toEqual({ kind: "fixed", unit, amount: base });
        expect(targetFor(card, level, true)).toEqual({ kind: "fixed", unit, amount: base * 2 });
      });
    });
  }

  it.each(SUITS.flatMap((s) => LEVELS.map((l) => [`K${s}` as Card, l] as const)))(
    "%s %s is any amount above zero, weekday and weekend",
    (card, level: Level) => {
      const unit = level === "walk" ? "min" : "km";
      expect(targetFor(card, level, false)).toEqual({ kind: "any", unit });
      expect(targetFor(card, level, true)).toEqual({ kind: "any", unit });
    },
  );

  it.each(["JK1", "JK2"] as Card[])("%s is a rest at every level, including the weekend", (card) => {
    for (const level of LEVELS) {
      expect(targetFor(card, level, false)).toEqual({ kind: "rest" });
      expect(targetFor(card, level, true)).toEqual({ kind: "rest" });
    }
  });

  it("covers every rank", () => {
    expect([...Object.keys(TABLE), "K"].sort()).toEqual([...RANKS].sort());
  });
});

describe("schedule", () => {
  it("draws Monday to Friday for four weeks", () => {
    const days = drawDays();
    expect(days).toHaveLength(20);
    expect(days[0]).toBe("2027-01-04");
    expect(days.at(-1)).toBe("2027-01-29");
    expect(endDate).toBe("2027-01-31");
  });

  it("maps draws to run days", () => {
    expect(runDays("2027-01-04")).toEqual(["2027-01-05"]); // Monday card, Tuesday run
    expect(runDays("2027-01-07")).toEqual(["2027-01-08"]); // Thursday card, Friday run
    expect(runDays("2027-01-08")).toEqual(["2027-01-09", "2027-01-10"]); // Friday card, weekend
    expect(runDays("2027-01-09")).toEqual([]);
  });

  it("makes Mondays rest days", () => {
    expect(drawDateFor("2027-01-11")).toBeNull();
    expect(drawDateFor("2027-01-04")).toBeNull();
  });

  it("finds the draw for each run day", () => {
    expect(drawDateFor("2027-01-05")).toBe("2027-01-04");
    expect(drawDateFor("2027-01-09")).toBe("2027-01-08");
    expect(drawDateFor("2027-01-10")).toBe("2027-01-08");
  });

  it("only draws on the final Friday when its weekend is inside the challenge", () => {
    expect(isDrawDay("2027-01-29")).toBe(true);
    expect(isDrawDay("2027-02-01")).toBe(false);
    expect(isDrawDay("2027-02-05")).toBe(false);
    expect(isDrawDay("2027-01-01")).toBe(false);
  });
});

describe("time zone", () => {
  it("uses Johannesburg time (UTC+2) for the date", () => {
    expect(localDate(new Date("2027-01-04T21:59:59Z"))).toBe("2027-01-04");
    expect(localDate(new Date("2027-01-04T22:00:00Z"))).toBe("2027-01-05");
    expect(localDate(new Date("2027-01-03T22:00:00Z"))).toBe("2027-01-04");
  });

  it("finds midnight in Johannesburg as a Unix time", () => {
    expect(new Date(startOfDay("2027-01-05") * 1000).toISOString()).toBe("2027-01-04T22:00:00.000Z");
  });

  it("validates dates", () => {
    expect(isDate("2027-01-04")).toBe(true);
    expect(isDate("2027-02-30")).toBe(false);
    expect(isDate("4 Jan")).toBe(false);
  });
});

describe("log windows", () => {
  it("opens on the run day and closes at the end of the next day", () => {
    expect(logWindow("2027-01-05")).toEqual({ opens: "2027-01-05", closes: "2027-01-06" });
    expect(canLog("2027-01-05", "2027-01-04")).toBe(false);
    expect(canLog("2027-01-05", "2027-01-05")).toBe(true);
    expect(canLog("2027-01-05", "2027-01-06")).toBe(true);
    expect(canLog("2027-01-05", "2027-01-07")).toBe(false);
  });

  it("keeps weekend runs open until the end of Monday", () => {
    for (const day of ["2027-01-09", "2027-01-10"]) {
      expect(logWindow(day)).toEqual({ opens: "2027-01-09", closes: "2027-01-11" });
      expect(canLog(day, "2027-01-11")).toBe(true);
      expect(canLog(day, "2027-01-12")).toBe(false);
    }
  });

  it("does not allow future runs or runs outside the challenge", () => {
    expect(canLog("2027-01-10", "2027-01-09")).toBe(false);
    expect(canLog("2027-01-03", "2027-01-03")).toBe(false);
  });

  it("lets a Monday run be logged on Monday or Tuesday", () => {
    expect(logWindow("2027-01-11")).toEqual({ opens: "2027-01-11", closes: "2027-01-12" });
  });
});

describe("checkDraw", () => {
  const mon = "2027-01-11";
  const tue = "2027-01-12";

  it("accepts a normal card", () => {
    expect(checkDraw("5H", tue, { [mon]: "3S" }, tue)).toEqual({ ok: true });
  });

  it("rejects a card already drawn", () => {
    expect(checkDraw("3S", tue, { [mon]: "3S" }, tue)).toEqual({ ok: false, reason: "already-drawn" });
  });

  it("rejects an 8, 9 or 10 after another, so it is put back", () => {
    for (const [prev, card] of [["8S", "10H"], ["10D", "9C"], ["9H", "8D"]] as [Card, Card][]) {
      expect(checkDraw(card, tue, { [mon]: prev }, tue)).toEqual({ ok: false, reason: "redraw-high" });
    }
  });

  it("allows a high card after a low card, a Joker or a gap", () => {
    expect(checkDraw("9H", tue, { [mon]: "7S" }, tue).ok).toBe(true);
    expect(checkDraw("9H", tue, { [mon]: "JK1" }, tue).ok).toBe(true);
    expect(checkDraw("9H", tue, {}, tue).ok).toBe(true);
  });

  it("compares with the last card drawn, even across a missing day", () => {
    expect(checkDraw("9H", "2027-01-14", { [mon]: "8S" }, "2027-01-14")).toEqual({
      ok: false,
      reason: "redraw-high",
    });
  });

  it("exempts Monday from the rule", () => {
    expect(checkDraw("10H", mon, { "2027-01-08": "9S" }, mon)).toEqual({ ok: true });
  });

  it("accepts a high card when only 8s, 9s and 10s remain", () => {
    const highs = new Set(["8", "9", "10"]);
    const others = DECK.filter((c) => !highs.has(rankOf(c)));
    const draws: Draws = Object.fromEntries(others.map((c, i) => [`2026-${String(i).padStart(5, "0")}`, c]));
    draws[mon] = "8S";
    expect(checkDraw("9H", tue, draws, tue)).toEqual({ ok: true });
    delete draws["2026-00000"]; // one non-high card back in the deck
    expect(checkDraw("9H", tue, draws, tue)).toEqual({ ok: false, reason: "redraw-high" });
  });

  it("lets the same day be entered twice to fix a typo, until its run starts", () => {
    expect(checkDraw("4C", mon, { [mon]: "3S" }, mon)).toEqual({ ok: true });
    expect(checkDraw("3S", mon, { [mon]: "3S" }, mon)).toEqual({ ok: true });
    expect(checkDraw("4C", mon, { [mon]: "3S" }, tue)).toEqual({ ok: false, reason: "locked" });
  });

  it("rejects weekends, future dates and dates outside the challenge", () => {
    expect(checkDraw("4C", "2027-01-09", {}, "2027-01-09").ok).toBe(false);
    expect(checkDraw("4C", tue, {}, mon)).toEqual({ ok: false, reason: "future" });
    expect(checkDraw("4C", "2027-02-01", {}, "2027-02-01")).toEqual({ ok: false, reason: "not-draw-day" });
  });
});

describe("the deck so far", () => {
  const mon = "2027-01-04";
  const tue = "2027-01-05";

  it("takes drawn cards out, and 8s, 9s and 10s after one of them", () => {
    expect(possibleCards(mon, {})).toHaveLength(54);
    const after = possibleCards(tue, { [mon]: "9S" });
    expect(after).toHaveLength(54 - 12);
    expect(after.some((c) => ["8", "9", "10"].includes(rankOf(c)))).toBe(false);
    expect(possibleCards(tue, { [mon]: "3S" })).toHaveLength(53);
  });

  it("finds the next draw still waiting for a card", () => {
    expect(nextDrawDate({}, "2026-12-20")).toBe(mon);
    expect(nextDrawDate({ [mon]: "3S" }, mon)).toBe(tue);
    expect(nextDrawDate({}, "2027-01-09")).toBe("2027-01-11");
    expect(nextDrawDate({}, "2027-02-01")).toBeNull();
  });
});
