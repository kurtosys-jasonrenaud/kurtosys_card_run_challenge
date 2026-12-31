import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index.ts";
import { signSession } from "./auth.ts";
import { newPerson, putPerson } from "./store.ts";

const ORIGIN = "https://site.example";

function fakeKV() {
  const data = new Map<string, string>();
  return {
    data,
    async get(key: string, type?: string) {
      const value = data.get(key) ?? null;
      return value !== null && type === "json" ? JSON.parse(value) : value;
    },
    async put(key: string, value: string) {
      data.set(key, value);
    },
    async delete(key: string) {
      data.delete(key);
    },
    async list({ prefix = "" }: { prefix?: string }) {
      const keys = [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true, cursor: "" };
    },
  };
}

function fakeLimit(max: number) {
  const counts = new Map<string, number>();
  return {
    async limit({ key }: { key: string }) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key)! <= max };
    },
  };
}

let env: Env & { KV: ReturnType<typeof fakeKV> };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-11T08:00:00Z")); // Monday 10:00 in Johannesburg
  env = {
    KV: fakeKV(),
    AUTH_LIMIT: fakeLimit(5),
    WRITE_LIMIT: fakeLimit(30),
    SESSION_SIGNING_KEY: "x".repeat(32),
    ALLOWED_ORIGINS: `${ORIGIN},http://localhost:5173`,
    ADMIN_IDS: "",
    SITE_URL: "https://site.example/app/",
    STRAVA_API: "https://strava.test",
    STRAVA_CLIENT_ID: "test-client",
    STRAVA_CLIENT_SECRET: "test-secret",
    TOKEN_ENC_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(7))),
    STRAVA_WEBHOOK_VERIFY_TOKEN: "verify-me",
  } as unknown as typeof env;
});
afterEach(() => vi.useRealTimers());

async function call(method: string, path: string, body?: unknown, token?: string, origin = ORIGIN) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await worker.fetch(
    new Request(`https://api.example${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

/** A person as Strava sign-in creates them (strava.test.ts covers that part), who then picks a name. */
async function join(name: string) {
  const person = newPerson();
  await putPerson(env.KV as unknown as KVNamespace, person);
  const token = await signSession(env.SESSION_SIGNING_KEY, person.id, person.tokenVersion);
  const res = await call("PATCH", "/api/me", { name }, token);
  expect(res.status).toBe(200);
  return { token, id: person.id };
}

describe("origin checks", () => {
  it("rejects other origins and requests with no origin", async () => {
    expect((await call("POST", "/api/strava/start", {}, undefined, "https://evil.example")).status).toBe(403);
    expect((await call("POST", "/api/strava/start", {}, undefined, "")).status).toBe(403);
  });

  it("answers preflight requests from the site and localhost", async () => {
    const res = await call("OPTIONS", "/api/me", undefined, undefined, "http://localhost:5173");
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
  });

  it("refuses to run without a signing key", async () => {
    env.SESSION_SIGNING_KEY = "";
    expect((await call("GET", "/api/me")).status).toBe(500);
  });
});

describe("names and sessions", () => {
  it("needs a sensible name", async () => {
    const { token } = await join("Ama Mensah");
    expect((await call("PATCH", "/api/me", { name: "A" }, token)).status).toBe(400);
    expect((await call("PATCH", "/api/me", { name: "Bad\u0000name" }, token)).status).toBe(400);
    expect((await call("GET", "/api/me", undefined, token)).body.name).toBe("Ama Mensah");
  });

  it("keeps names unique, ignoring case", async () => {
    await join("Ama");
    const ben = await join("Ben");
    expect((await call("PATCH", "/api/me", { name: "ama" }, ben.token)).status).toBe(409);
  });

  it("rejects missing, tampered and expired tokens", async () => {
    const { token } = await join("Ama");
    expect((await call("GET", "/api/me")).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, `${token}x`)).status).toBe(401);
    vi.setSystemTime(new Date("2027-02-11T08:00:00Z"));
    expect((await call("GET", "/api/me", undefined, token)).status).toBe(401);
  });

  it("signs out every device", async () => {
    const { token, id } = await join("Ama");
    const other = await signSession(env.SESSION_SIGNING_KEY, id, 1);
    expect((await call("POST", "/api/signout", undefined, token)).status).toBe(204);
    expect((await call("GET", "/api/me", undefined, token)).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, other)).status).toBe(401);
  });

  it("rate-limits signing in", async () => {
    for (let i = 0; i < 5; i++) await call("POST", "/api/strava/session", { code: "x" });
    expect((await call("POST", "/api/strava/start")).status).toBe(429);
  });

  it("rejects unreadable and oversized requests", async () => {
    expect((await call("POST", "/api/strava/session", "{not json")).status).toBe(400);
    expect((await call("POST", "/api/strava/session", { code: "x".repeat(5000) })).status).toBe(413);
  });
});

describe("profile", () => {
  it("renames, frees the old name and changes the default level", async () => {
    const { token } = await join("Ama");
    const res = await call("PATCH", "/api/me", { name: "Ama M", defaultLevel: "full" }, token);
    expect(res.body).toMatchObject({ name: "Ama M", defaultLevel: "full" });
    await join("Ama");
    expect((await call("PATCH", "/api/me", { defaultLevel: "fast" }, token)).status).toBe(400);
  });

  it("deletes the account and all its data", async () => {
    const { token } = await join("Ama");
    expect((await call("DELETE", "/api/me", undefined, token)).status).toBe(204);
    expect(env.KV.data.size).toBe(0);
    expect((await call("GET", "/api/me", undefined, token)).status).toBe(401);
  });
});

describe("office card entry", () => {
  it("only lets admins enter cards, and applies the draw rules", async () => {
    const admin = await join("Organiser");
    const runner = await join("Ama");
    env.ADMIN_IDS = admin.id;

    expect((await call("PUT", "/api/draws/2027-01-11", { card: "8S" }, runner.token)).status).toBe(403);
    expect((await call("PUT", "/api/draws/2027-01-11", { card: "ZZ" }, admin.token)).status).toBe(400);
    expect((await call("PUT", "/api/draws/2027-01-11", { card: "8S" }, admin.token)).body.draws).toEqual({
      "2027-01-11": "8S",
    });
    expect((await call("PUT", "/api/draws/2027-01-12", { card: "9S" }, admin.token)).status).toBe(409); // future

    vi.setSystemTime(new Date("2027-01-12T08:00:00Z"));
    const high = await call("PUT", "/api/draws/2027-01-12", { card: "9S" }, admin.token);
    expect(high.status).toBe(409);
    expect(high.body.error).toMatch(/Put it back/);
    expect((await call("PUT", "/api/draws/2027-01-12", { card: "8S" }, admin.token)).status).toBe(409); // drawn
    expect((await call("PUT", "/api/draws/2027-01-12", { card: "2S" }, admin.token)).status).toBe(200);
    expect((await call("PUT", "/api/draws/2027-01-11", { card: "3S" }, admin.token)).status).toBe(409); // locked
  });

  it("reports whether I am an admin", async () => {
    const admin = await join("Organiser");
    env.ADMIN_IDS = ` other, ${admin.id}`;
    expect((await call("GET", "/api/me", undefined, admin.token)).body.isAdmin).toBe(true);
  });
});

describe("logging runs", () => {
  async function setup() {
    const admin = await join("Organiser");
    env.ADMIN_IDS = admin.id;
    await call("PUT", "/api/draws/2027-01-11", { card: "4S" }, admin.token); // Tue 12: 2 km
    return admin;
  }

  it("logs a run, scores it and lets me undo it while open", async () => {
    const { token } = await setup();
    vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
    const logged = await call("POST", "/api/entries", { date: "2027-01-12", km: "2.1" }, token);
    expect(logged.status).toBe(201);
    expect(logged.body.score.completed).toBe(1);
    expect(logged.body.entries[0]).toMatchObject({ date: "2027-01-12", km: 2.1, source: "manual" });

    const undone = await call("DELETE", `/api/entries/${logged.body.entries[0].id}`, undefined, token);
    expect(undone.body.score.completed).toBe(0);
  });

  it("only accepts runs inside their window", async () => {
    const { token } = await setup();
    expect((await call("POST", "/api/entries", { date: "2027-01-12", km: 2 }, token)).status).toBe(409); // future
    vi.setSystemTime(new Date("2027-01-14T08:00:00Z"));
    expect((await call("POST", "/api/entries", { date: "2027-01-12", km: 2 }, token)).status).toBe(409); // closed
    expect((await call("POST", "/api/entries", { date: "2027-01-14", km: -1 }, token)).status).toBe(400);
    expect((await call("POST", "/api/entries", { date: "2027-01-14" }, token)).status).toBe(400);
  });

  it("does not undo a run after its window closes", async () => {
    const { token } = await setup();
    vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
    const logged = await call("POST", "/api/entries", { date: "2027-01-12", km: 2 }, token);
    vi.setSystemTime(new Date("2027-01-14T08:00:00Z"));
    expect((await call("DELETE", `/api/entries/${logged.body.entries[0].id}`, undefined, token)).status).toBe(409);
  });

  it("changes the level for a run until it closes", async () => {
    const { token } = await setup();
    const res = await call("PUT", "/api/levels/2027-01-11", { level: "walk" }, token);
    expect(res.body.levels).toEqual({ "2027-01-11": "walk" });
    vi.setSystemTime(new Date("2027-01-14T08:00:00Z"));
    expect((await call("PUT", "/api/levels/2027-01-11", { level: "full" }, token)).status).toBe(409);
  });
});

describe("leaderboard", () => {
  it("ranks by targets completed, shares tied ranks and highlights me", async () => {
    const admin = await join("Organiser");
    env.ADMIN_IDS = admin.id;
    await call("PUT", "/api/draws/2027-01-11", { card: "4S" }, admin.token);
    const ama = await join("Ama");
    const ben = await join("Ben");
    vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
    await call("POST", "/api/entries", { date: "2027-01-12", km: 3 }, ama.token);
    await call("POST", "/api/entries", { date: "2027-01-12", km: 2 }, ben.token);

    const res = await call("GET", "/api/leaderboard", undefined, ama.token);
    expect(res.body.rows.map((r: { name: string; rank: number; me: boolean }) => [r.name, r.rank, r.me])).toEqual([
      ["Ama", 1, true],
      ["Ben", 1, false],
      ["Organiser", 3, false],
    ]);
  });

  it("shows only names and results, never ids, entries or codes", async () => {
    const ama = await join("Ama");
    const res = await call("GET", "/api/leaderboard", undefined, ama.token);
    expect(Object.keys(res.body.rows[0]).sort()).toEqual(["completed", "days", "me", "name", "rank", "totalKm"]);
    expect(JSON.stringify(res.body)).not.toContain(ama.id);
  });

  it("leaves out people who have not chosen a name yet", async () => {
    const ama = await join("Ama");
    await putPerson(env.KV as unknown as KVNamespace, newPerson());
    const res = await call("GET", "/api/leaderboard", undefined, ama.token);
    expect(res.body.rows.map((r: { name: string }) => r.name)).toEqual(["Ama"]);
  });

  it("is public, but marks no one as me and never shows ids", async () => {
    const ama = await join("Ama");
    const res = await call("GET", "/api/leaderboard");
    expect(res.status).toBe(200);
    expect(res.body.rows).toEqual([expect.objectContaining({ name: "Ama", me: false })]);
    expect(JSON.stringify(res.body)).not.toContain(ama.id);
  });

  it("still asks a signed-out session to sign in again", async () => {
    expect((await call("GET", "/api/leaderboard", undefined, "not-a-token")).status).toBe(401);
  });

  it("caches the standings but shows a change straight away", async () => {
    const admin = await join("Organiser");
    env.ADMIN_IDS = admin.id;
    await call("PUT", "/api/draws/2027-01-11", { card: "4S" }, admin.token);
    const ama = await join("Ama");
    vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
    const before = await call("GET", "/api/leaderboard");
    expect(env.KV.data.has("board")).toBe(true);
    await call("POST", "/api/entries", { date: "2027-01-12", km: 2 }, ama.token);
    const after = await call("GET", "/api/leaderboard");
    const ama1 = (res: typeof before) => res.body.rows.find((r: { name: string }) => r.name === "Ama");
    expect([ama1(before).completed, ama1(after).completed]).toEqual([0, 1]);
  });

  it("works out the standings again when the day changes", async () => {
    const admin = await join("Organiser");
    env.ADMIN_IDS = admin.id;
    await call("PUT", "/api/draws/2027-01-11", { card: "4S" }, admin.token);
    vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
    expect((await call("GET", "/api/leaderboard")).body.rows[0].days["2027-01-11"]).toBe("open");
    vi.setSystemTime(new Date("2027-01-14T08:00:00Z"));
    expect((await call("GET", "/api/leaderboard")).body.rows[0].days["2027-01-11"]).toBe("miss");
  });
});
