/**
 * Strava tests against an invented mock of the Strava API. No real Strava data is used.
 * The journey test at the end is the end-to-end flow: join with Strava, choose a name, see the
 * target, log a run, add a Strava run and appear on the leaderboard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index.ts";
import { signSession } from "./auth.ts";
import { newPerson, putPerson } from "./store.ts";

const ORIGIN = "https://site.example";
const NOW = () => Math.floor(Date.now() / 1000);

// Invented fixtures, in the shape of Strava's summary activities.
const FIXTURES = [
  { id: 101, sport_type: "Run", distance: 2150, moving_time: 780, start_date_local: "2027-01-12T06:30:00Z", map: { summary_polyline: "x" } },
  { id: 102, sport_type: "Walk", distance: 3000, moving_time: 1800, start_date_local: "2027-01-12T12:00:00Z" },
  { id: 103, sport_type: "Ride", distance: 20000, moving_time: 3600, start_date_local: "2027-01-12T17:00:00Z" },
];

interface Mock {
  calls: { path: string; body: string; auth: string | null }[];
  tokenStatus: number;
  activitiesStatus: number;
  athleteId: number;
  issued: number;
}
let mock: Mock;

function stravaMock() {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = init?.body ? String(init.body) : "";
    const auth = new Headers(init?.headers).get("Authorization");
    mock.calls.push({ path: url.pathname, body, auth });
    if (url.pathname === "/oauth/token") {
      if (mock.tokenStatus !== 200) return new Response("{}", { status: mock.tokenStatus });
      mock.issued += 1;
      return Response.json({
        access_token: `access-${mock.issued}`,
        refresh_token: `refresh-${mock.issued}`,
        expires_at: NOW() + 6 * 3600,
        athlete: { id: mock.athleteId },
      });
    }
    if (url.pathname === "/oauth/deauthorize") return Response.json({});
    if (url.pathname === "/api/v3/athlete/activities") {
      if (mock.activitiesStatus !== 200) return new Response("{}", { status: mock.activitiesStatus });
      return Response.json(FIXTURES);
    }
    return new Response("not found", { status: 404 });
  });
}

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
      return { keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
    },
  };
}

let env: Env & { KV: ReturnType<typeof fakeKV> };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T15:00:00Z")); // Tuesday 17:00 in Johannesburg
  mock = { calls: [], tokenStatus: 200, activitiesStatus: 200, athleteId: 4242, issued: 0 };
  vi.stubGlobal("fetch", stravaMock());
  env = {
    KV: fakeKV(),
    AUTH_LIMIT: { limit: async () => ({ success: true }) },
    WRITE_LIMIT: { limit: async () => ({ success: true }) },
    SESSION_SIGNING_KEY: "x".repeat(32),
    ALLOWED_ORIGINS: ORIGIN,
    ADMIN_IDS: "",
    SITE_URL: "https://site.example/app/",
    STRAVA_API: "https://strava.test",
    STRAVA_CLIENT_ID: "test-client",
    STRAVA_CLIENT_SECRET: "test-secret",
    TOKEN_ENC_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(7))),
    STRAVA_WEBHOOK_VERIFY_TOKEN: "verify-me",
  } as unknown as typeof env;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function call(method: string, path: string, body?: unknown, token?: string, origin: string | null = ORIGIN) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await worker.fetch(
    new Request(`https://api.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    env,
  );
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

/** A named person with no Strava tokens, as after disconnecting. */
async function join(name: string) {
  const person = newPerson();
  await putPerson(env.KV as unknown as KVNamespace, person);
  const token = await signSession(env.SESSION_SIGNING_KEY, person.id, person.tokenVersion);
  await call("PATCH", "/api/me", { name }, token);
  return { token, id: person.id };
}

/** Runs the OAuth round trip: start, then Strava redirecting back to the callback. */
async function oauth(start: { url: string }, params: Record<string, string> = {}) {
  const state = new URL(start.url).searchParams.get("state")!;
  const query = new URLSearchParams({ state, code: "good-code", scope: "read,activity:read", ...params });
  const res = await call("GET", `/api/strava/callback?${query}`, undefined, undefined, null);
  return { status: res.status, location: res.headers.get("Location") ?? "", state };
}

/** Signs in with Strava and swaps the one-time code for a session. */
async function signIn() {
  const start = await call("POST", "/api/strava/start", undefined, undefined);
  const result = await oauth(start.body);
  const code = new URLSearchParams(result.location.split("#")[1]).get("code") ?? "";
  const session = await call("POST", "/api/strava/session", { code });
  return { result, code, token: session.body?.token as string };
}

/** Joins the way people really do: Strava first, then a name. */
async function signUp(name: string, athleteId: number) {
  mock.athleteId = athleteId;
  const { token } = await signIn();
  await call("PATCH", "/api/me", { name }, token);
  return { token };
}

async function connect(token: string, params?: Record<string, string>) {
  const start = await call("POST", "/api/strava/connect", undefined, token);
  return oauth(start.body, params);
}

const stored = () => [...env.KV.data.values()].join(" ");

async function enterCard(card = "4S") {
  const admin = await join("Organiser");
  env.ADMIN_IDS = admin.id;
  vi.setSystemTime(new Date("2027-01-11T08:00:00Z"));
  await call("PUT", "/api/draws/2027-01-11", { card }, admin.token);
  vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
}

describe("connecting Strava", () => {
  it("asks only for activity:read with a single-use state", async () => {
    const { token } = await join("Ama");
    const start = await call("POST", "/api/strava/connect", undefined, token);
    const url = new URL(start.body.url);
    expect(url.origin + url.pathname).toBe("https://strava.test/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("activity:read");
    expect(url.searchParams.get("redirect_uri")).toBe("https://api.example/api/strava/callback");
    expect(url.searchParams.get("state")).toMatch(/^[\w-]{40,}$/);
  });

  it("connects, encrypts the tokens and reports the connection", async () => {
    const { token } = await join("Ama");
    const result = await connect(token);
    expect(result.status).toBe(302);
    expect(result.location).toBe("https://site.example/app/#strava=connected");
    expect(stored()).not.toContain("access-1");
    expect(stored()).not.toContain("refresh-1");
    expect(stored()).not.toContain("test-secret");
    expect((await call("GET", "/api/me", undefined, token)).body.stravaConnected).toBe(true);
  });

  it("rejects a reused or unknown state", async () => {
    const { token } = await join("Ama");
    const start = await call("POST", "/api/strava/connect", undefined, token);
    await oauth(start.body);
    expect((await oauth(start.body)).location).toContain("#strava=expired");
    expect((await oauth({ url: "https://strava.test/?state=made-up" })).location).toContain("#strava=expired");
  });

  it("checks the scope actually granted", async () => {
    const { token } = await join("Ama");
    expect((await connect(token, { scope: "read" })).location).toContain("#strava=missing-scope");
    expect(env.KV.data.has(`strava:${(await call("GET", "/api/me", undefined, token)).body.id}`)).toBe(false);
  });

  it("handles a refusal, the athlete limit and a busy Strava", async () => {
    const { token } = await join("Ama");
    expect((await connect(token, { error: "access_denied" })).location).toContain("#strava=denied");
    mock.tokenStatus = 403;
    expect((await connect(token)).location).toContain("#strava=limit");
    mock.tokenStatus = 429;
    expect((await connect(token)).location).toContain("#strava=busy");
  });

  it("does not let one Strava account join two people", async () => {
    const ama = await join("Ama");
    const ben = await join("Ben");
    await connect(ama.token);
    expect((await connect(ben.token)).location).toContain("#strava=taken");
  });

  it("ignores callbacks and webhooks for the origin check, but nothing else", async () => {
    expect((await call("GET", "/api/strava/callback?state=x", undefined, undefined, null)).status).toBe(302);
    expect((await call("POST", "/api/strava/connect", undefined, undefined, null)).status).toBe(403);
  });
});

describe("signing in with Strava", () => {
  it("signs in a connected person with a single-use code", async () => {
    const { token, id } = await join("Ama");
    await connect(token);
    const { result, code, token: session } = await signIn();
    expect(result.location).toContain("#strava=signed-in&code=");
    expect((await call("GET", "/api/me", undefined, session)).body.id).toBe(id);
    expect((await call("POST", "/api/strava/session", { code })).status).toBe(403);
    expect(stored()).not.toContain(code);
  });

  it("joins a new Strava athlete, who stays off the leaderboard until they choose a name", async () => {
    const { token } = await signIn();
    const me = await call("GET", "/api/me", undefined, token);
    expect(me.body).toMatchObject({ name: "", stravaConnected: true });
    expect((await call("GET", "/api/leaderboard", undefined, token)).body.rows).toEqual([]);
    await call("PATCH", "/api/me", { name: "Ama" }, token);
    const rows = (await call("GET", "/api/leaderboard", undefined, token)).body.rows;
    expect(rows.map((r: { name: string }) => r.name)).toEqual(["Ama"]);
  });

  it("signs the same person in again after they disconnect Strava", async () => {
    const { token } = await signUp("Ama", 4242);
    const id = (await call("GET", "/api/me", undefined, token)).body.id;
    await call("DELETE", "/api/strava", undefined, token);
    const again = await signIn();
    const me = await call("GET", "/api/me", undefined, again.token);
    expect(me.body).toMatchObject({ id, name: "Ama", stravaConnected: true });
  });
});

describe("private progress and publishing", () => {
  it("lists only runs and walks, with no map data, and caches them briefly", async () => {
    const { token } = await join("Ama");
    await connect(token);
    const res = await call("GET", "/api/strava", undefined, token);
    expect(res.body.activities).toEqual([
      { id: 101, date: "2027-01-12", type: "Run", km: 2.15, min: 13 },
      { id: 102, date: "2027-01-12", type: "Walk", km: 3, min: 30 },
    ]);
    expect(stored()).not.toContain("summary_polyline");
    await call("GET", "/api/strava", undefined, token);
    expect(mock.calls.filter((c) => c.path === "/api/v3/athlete/activities")).toHaveLength(1);
  });

  it("publishes a chosen run once, and only runs at km levels", async () => {
    await enterCard();
    const { token } = await join("Ama");
    await connect(token);
    const res = await call("POST", "/api/strava/publish", { activityId: 101 }, token);
    expect(res.status).toBe(201);
    expect(res.body.score.completed).toBe(1);
    expect(res.body.entries[0]).toMatchObject({ source: "strava", activityId: 101, km: 2.15 });
    expect((await call("POST", "/api/strava/publish", { activityId: 101 }, token)).status).toBe(409);
    expect((await call("POST", "/api/strava/publish", { activityId: 102 }, token)).status).toBe(409);
    expect((await call("POST", "/api/strava/publish", { activityId: 103 }, token)).status).toBe(404);
  });

  it("counts walks for walk or jog", async () => {
    await enterCard();
    const { token } = await join("Ama");
    await connect(token);
    await call("PUT", "/api/levels/2027-01-11", { level: "walk" }, token);
    expect((await call("POST", "/api/strava/publish", { activityId: 102 }, token)).body.score.completed).toBe(1);
  });

  it("refreshes an expired token and keeps the rotated refresh token", async () => {
    const { token } = await join("Ama");
    await connect(token);
    vi.setSystemTime(new Date("2027-01-13T15:00:00Z"));
    await call("GET", "/api/strava", undefined, token);
    const refreshes = mock.calls.filter((c) => c.path === "/oauth/token" && c.body.includes("refresh_token"));
    expect(JSON.parse(refreshes[0]!.body).refresh_token).toBe("refresh-1");
    expect(mock.calls.at(-1)!.auth).toBe("Bearer access-2");
    expect(stored()).not.toContain("refresh-2");
  });

  it("says when Strava is busy, and manual logging still works", async () => {
    const { token } = await join("Ama");
    await connect(token);
    mock.activitiesStatus = 429;
    const res = await call("GET", "/api/strava", undefined, token);
    expect(res.body).toEqual({ connected: true, error: expect.stringMatching(/busy/) });
    expect((await call("POST", "/api/entries", { date: "2027-01-12", km: 2 }, token)).status).toBe(201);
  });

  it("forgets the connection when Strava says access was revoked", async () => {
    const { token } = await join("Ama");
    await connect(token);
    mock.activitiesStatus = 401;
    const res = await call("GET", "/api/strava", undefined, token);
    expect(res.body).toEqual({ connected: false, error: expect.stringMatching(/ended/) });
  });
});

describe("disconnecting", () => {
  it("revokes access, then deletes tokens, cache and Strava runs but keeps manual runs", async () => {
    await enterCard();
    const { token } = await join("Ama");
    await connect(token);
    await call("POST", "/api/strava/publish", { activityId: 101 }, token);
    await call("POST", "/api/entries", { date: "2027-01-12", km: 1 }, token);
    const res = await call("DELETE", "/api/strava", undefined, token);
    expect(mock.calls.find((c) => c.path === "/oauth/deauthorize")!.body).toContain("access_token=access-1");
    expect(res.body.stravaConnected).toBe(false);
    expect(res.body.entries.map((e: { source: string }) => e.source)).toEqual(["manual"]);
    // Only the athlete id stays, so Ama can sign in with Strava again.
    expect([...env.KV.data.keys()].filter((k) => /^(strava|athlete|strava-cache):/.test(k))).toEqual(["athlete:4242"]);
  });

  it("revokes Strava when the account is deleted", async () => {
    const { token } = await join("Ama");
    await connect(token);
    await call("DELETE", "/api/me", undefined, token);
    expect(mock.calls.some((c) => c.path === "/oauth/deauthorize")).toBe(true);
    expect(env.KV.data.size).toBe(0);
  });
});

describe("webhook", () => {
  it("answers Strava's subscription check only with the right token", async () => {
    const ok = await call("GET", "/api/strava/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=abc", undefined, undefined, null);
    expect(ok.body).toEqual({ "hub.challenge": "abc" });
    const bad = await call("GET", "/api/strava/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=abc", undefined, undefined, null);
    expect(bad.status).toBe(403);
  });

  it("deletes everything from Strava when the athlete deauthorises", async () => {
    const { token } = await join("Ama");
    await connect(token);
    const event = { object_type: "athlete", aspect_type: "update", owner_id: 4242, object_id: 4242, updates: { authorized: "false" } };
    expect((await call("POST", "/api/strava/webhook?key=verify-me", event, undefined, null)).status).toBe(200);
    expect((await call("GET", "/api/me", undefined, token)).body.stravaConnected).toBe(false);
  });

  it("removes a published run when the activity is deleted on Strava", async () => {
    await enterCard();
    const { token } = await join("Ama");
    await connect(token);
    await call("POST", "/api/strava/publish", { activityId: 101 }, token);
    await call("POST", "/api/strava/webhook?key=verify-me", { object_type: "activity", aspect_type: "delete", owner_id: 4242, object_id: 101 }, undefined, null);
    expect((await call("GET", "/api/me", undefined, token)).body.entries).toEqual([]);
  });

  it("refuses events without the secret key, so nobody can fake a deauthorisation", async () => {
    const { token } = await join("Ama");
    await connect(token);
    const event = { object_type: "athlete", aspect_type: "update", owner_id: 4242, object_id: 4242, updates: { authorized: "false" } };
    expect((await call("POST", "/api/strava/webhook", event, undefined, null)).status).toBe(403);
    expect((await call("POST", "/api/strava/webhook?key=nope", event, undefined, null)).status).toBe(403);
    expect((await call("GET", "/api/me", undefined, token)).body.stravaConnected).toBe(true);
  });

  it("ignores events for unknown athletes and unreadable bodies", async () => {
    expect((await call("POST", "/api/strava/webhook?key=verify-me", { owner_id: 1 }, undefined, null)).status).toBe(200);
  });
});

describe("journey", () => {
  it("joins, sees the target, logs and publishes runs, and appears on the leaderboard", async () => {
    await enterCard("6H"); // Tue 12 Jan: 3 km at half deck
    const ama = await signUp("Ama", 4242);
    const ben = await signUp("Ben", 5151);

    const me = await call("GET", "/api/me", undefined, ama.token);
    expect(me.body.draws["2027-01-11"]).toBe("6H");
    expect(me.body.score.targets[0]).toMatchObject({ target: { kind: "fixed", unit: "km", amount: 3 }, status: "open" });

    await call("POST", "/api/strava/publish", { activityId: 101 }, ama.token); // 2.15 km
    await call("POST", "/api/entries", { date: "2027-01-12", km: 1 }, ama.token); // plus 1 km by hand
    await call("POST", "/api/entries", { date: "2027-01-12", km: 3 }, ben.token);

    const board = await call("GET", "/api/leaderboard", undefined, ama.token);
    expect(board.body.rows.map((r: { name: string; rank: number; completed: number; me: boolean }) => [r.name, r.rank, r.completed, r.me])).toEqual([
      ["Ama", 1, 1, true],
      ["Ben", 1, 1, false],
      ["Organiser", 3, 0, false],
    ]);
    expect(JSON.stringify(board.body)).not.toMatch(/activityId|athlete|strava/i);
  });
});
