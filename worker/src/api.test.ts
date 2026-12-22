import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index.ts";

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
    INVITE_CODE: "office-2027",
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

async function join(name: string) {
  const res = await call("POST", "/api/join", { inviteCode: "office-2027", name });
  expect(res.status).toBe(201);
  const me = await call("GET", "/api/me", undefined, res.body.token);
  return { token: res.body.token as string, recoveryCode: res.body.recoveryCode as string, id: me.body.id as string };
}

describe("origin checks", () => {
  it("rejects other origins and requests with no origin", async () => {
    expect((await call("POST", "/api/join", {}, undefined, "https://evil.example")).status).toBe(403);
    expect((await call("POST", "/api/join", {}, undefined, "")).status).toBe(403);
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

describe("joining and signing in", () => {
  it("needs the right invite code and a sensible name", async () => {
    expect((await call("POST", "/api/join", { inviteCode: "wrong", name: "Ama" })).status).toBe(403);
    expect((await call("POST", "/api/join", { inviteCode: "office-2027", name: "A" })).status).toBe(400);
    expect((await call("POST", "/api/join", { inviteCode: "office-2027", name: "Bad\u0000name" })).status).toBe(400);
  });

  it("joins, shows a recovery code once and stores only its hash", async () => {
    const { recoveryCode, id } = await join("Ama Mensah");
    expect(recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    const stored = [...env.KV.data.values()].join(" ");
    expect(stored).not.toContain(recoveryCode);
    expect(stored).not.toContain(recoveryCode.replace(/-/g, ""));
    expect(JSON.parse(env.KV.data.get(`person:${id}`)!).name).toBe("Ama Mensah");
  });

  it("keeps names unique, ignoring case", async () => {
    await join("Ama");
    expect((await call("POST", "/api/join", { inviteCode: "office-2027", name: "ama" })).status).toBe(409);
  });

  it("signs in on another device with the recovery code, in any format", async () => {
    const { recoveryCode, id } = await join("Ama");
    const res = await call("POST", "/api/recover", { recoveryCode: recoveryCode.toLowerCase().replace(/-/g, " ") });
    expect(res.status).toBe(200);
    expect((await call("GET", "/api/me", undefined, res.body.token)).body.id).toBe(id);
    expect((await call("POST", "/api/recover", { recoveryCode: "AAAAA-AAAAA-AAAAA-AAAAA" })).status).toBe(403);
  });

  it("rejects missing, tampered and expired tokens", async () => {
    const { token } = await join("Ama");
    expect((await call("GET", "/api/me")).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, `${token}x`)).status).toBe(401);
    vi.setSystemTime(new Date("2027-02-11T08:00:00Z"));
    expect((await call("GET", "/api/me", undefined, token)).status).toBe(401);
  });

  it("signs out every device", async () => {
    const { token, recoveryCode } = await join("Ama");
    const other = (await call("POST", "/api/recover", { recoveryCode })).body.token;
    expect((await call("POST", "/api/signout", undefined, token)).status).toBe(204);
    expect((await call("GET", "/api/me", undefined, token)).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, other)).status).toBe(401);
  });

  it("rate-limits joining and recovery", async () => {
    for (let i = 0; i < 5; i++) await call("POST", "/api/recover", { recoveryCode: "x" });
    expect((await call("POST", "/api/join", { inviteCode: "office-2027", name: "Ama" })).status).toBe(429);
  });

  it("rejects unreadable and oversized requests", async () => {
    expect((await call("POST", "/api/join", "{not json")).status).toBe(400);
    expect((await call("POST", "/api/join", { name: "x".repeat(5000) })).status).toBe(413);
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

  it("is only visible when signed in", async () => {
    expect((await call("GET", "/api/leaderboard")).status).toBe(401);
  });
});
