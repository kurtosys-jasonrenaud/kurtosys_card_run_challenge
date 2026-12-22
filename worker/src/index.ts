import {
  DRAW_MESSAGES,
  canLog,
  checkDraw,
  isCard,
  isDate,
  isDrawDay,
  isLevel,
  localDate,
  logWindow,
  runDays,
} from "@card-run/shared/rules";
import { rank, scorePerson } from "@card-run/shared/score";
import {
  newRecoveryCode,
  normaliseRecoveryCode,
  sameSecret,
  sha256,
  signSession,
  verifySession,
} from "./auth.ts";
import {
  type Person,
  deletePerson,
  getDraws,
  getPerson,
  listPeople,
  nameKey,
  putDraws,
  putPerson,
  recoveryKey,
} from "./store.ts";
import { HttpError, json } from "./http.ts";
import {
  type StravaEnv,
  callback,
  disconnect,
  isConnected,
  publish,
  recentActivities,
  redeemLogin,
  startAuth,
  verifyWebhook,
  webhookEvent,
} from "./strava.ts";

export interface Env extends StravaEnv {
  KV: KVNamespace;
  AUTH_LIMIT: RateLimit;
  WRITE_LIMIT: RateLimit;
  INVITE_CODE: string;
  SESSION_SIGNING_KEY: string;
  ALLOWED_ORIGINS: string;
  ADMIN_IDS?: string;
}


const MAX_BODY = 4096;
const MAX_ENTRIES = 300;


async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "That request is too large.");
  try {
    const body: unknown = JSON.parse(text || "{}");
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, "That request could not be read.");
}

async function limit(binding: RateLimit, key: string) {
  const { success } = await binding.limit({ key });
  if (!success) throw new HttpError(429, "Too many attempts. Please wait a minute and try again.");
}

function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 40 || /\p{C}/u.test(name)) {
    throw new HttpError(400, "Please enter a name between 2 and 40 characters.");
  }
  return name;
}

function amount(value: unknown, max: number): number {
  if (value === undefined || value === null || value === "") return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, "Please enter a valid distance or time.");
  return Math.round(n * 100) / 100;
}

async function claimName(env: Env, name: string, id: string) {
  const owner = await env.KV.get(nameKey(name));
  if (owner && owner !== id) throw new HttpError(409, "That name is taken. Please add an initial.");
  await env.KV.put(nameKey(name), id);
}

async function authenticate(request: Request, env: Env): Promise<Person> {
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  const session = token ? await verifySession(env.SESSION_SIGNING_KEY, token) : null;
  const person = session ? await getPerson(env.KV, session.sub) : null;
  if (!person || person.tokenVersion !== session?.v) throw new HttpError(401, "Please sign in again.");
  return person;
}

const isAdmin = (env: Env, person: Person) =>
  (env.ADMIN_IDS ?? "").split(",").map((s) => s.trim()).includes(person.id);

async function signedIn(env: Env, person: Person) {
  return { token: await signSession(env.SESSION_SIGNING_KEY, person.id, person.tokenVersion) };
}

async function myState(env: Env, person: Person) {
  const today = localDate(new Date());
  const draws = await getDraws(env.KV);
  return {
    id: person.id,
    name: person.name,
    defaultLevel: person.defaultLevel,
    isAdmin: isAdmin(env, person),
    today,
    draws,
    levels: person.levels,
    entries: person.entries,
    score: scorePerson(person, draws, today),
    stravaConnected: await isConnected(env, person.id),
  };
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method;
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";

  // Public: joining and recovery.
  if (method === "POST" && pathname === "/api/join") {
    await limit(env.AUTH_LIMIT, `ip:${ip}`);
    const body = await readBody(request);
    if (!env.INVITE_CODE || !(await sameSecret(String(body.inviteCode ?? "").trim(), env.INVITE_CODE))) {
      throw new HttpError(403, "That invite code is not right.");
    }
    const name = cleanName(body.name);
    const recoveryCode = newRecoveryCode();
    const person: Person = {
      id: crypto.randomUUID(),
      name,
      defaultLevel: "half",
      levels: {},
      entries: [],
      recoveryHash: await sha256(normaliseRecoveryCode(recoveryCode)),
      tokenVersion: 1,
      createdAt: new Date().toISOString(),
    };
    await claimName(env, name, person.id);
    await Promise.all([putPerson(env.KV, person), env.KV.put(recoveryKey(person.recoveryHash), person.id)]);
    return json(201, { ...(await signedIn(env, person)), recoveryCode });
  }

  if (method === "POST" && pathname === "/api/recover") {
    await limit(env.AUTH_LIMIT, `ip:${ip}`);
    const body = await readBody(request);
    const code = normaliseRecoveryCode(String(body.recoveryCode ?? ""));
    const id = code.length === 20 ? await env.KV.get(recoveryKey(await sha256(code))) : null;
    const person = id ? await getPerson(env.KV, id) : null;
    if (!person) throw new HttpError(403, "That recovery code is not right.");
    return json(200, await signedIn(env, person));
  }

  if (method === "POST" && pathname === "/api/strava/start") {
    await limit(env.AUTH_LIMIT, `ip:${ip}`);
    return json(200, await startAuth(env, request, "signin"));
  }

  if (method === "POST" && pathname === "/api/strava/session") {
    await limit(env.AUTH_LIMIT, `ip:${ip}`);
    const body = await readBody(request);
    const id = typeof body.code === "string" ? await redeemLogin(env, body.code) : null;
    const person = id ? await getPerson(env.KV, id) : null;
    if (!person) throw new HttpError(403, "That sign-in link has expired. Please try again.");
    return json(200, await signedIn(env, person));
  }

  // Everything else needs a session.
  const person = await authenticate(request, env);
  const today = localDate(new Date());
  if (method !== "GET") await limit(env.WRITE_LIMIT, person.id);

  if (pathname === "/api/me") {
    if (method === "GET") return json(200, await myState(env, person));
    if (method === "PATCH") {
      const body = await readBody(request);
      if (body.name !== undefined) {
        const name = cleanName(body.name);
        if (name !== person.name) {
          await claimName(env, name, person.id);
          if (nameKey(name) !== nameKey(person.name)) await env.KV.delete(nameKey(person.name));
          person.name = name;
        }
      }
      if (body.defaultLevel !== undefined) {
        if (!isLevel(body.defaultLevel)) throw new HttpError(400, "Please choose a level.");
        person.defaultLevel = body.defaultLevel;
      }
      await putPerson(env.KV, person);
      return json(200, await myState(env, person));
    }
    if (method === "DELETE") {
      await disconnect(env, person.id);
      await deletePerson(env.KV, person);
      return json(204, null);
    }
  }

  if (method === "POST" && pathname === "/api/signout") {
    person.tokenVersion += 1;
    await putPerson(env.KV, person);
    return json(204, null);
  }

  const levelMatch = pathname.match(/^\/api\/levels\/(\d{4}-\d{2}-\d{2})$/);
  if (method === "PUT" && levelMatch) {
    const drawDate = levelMatch[1]!;
    const body = await readBody(request);
    if (!isDrawDay(drawDate) || !isLevel(body.level)) throw new HttpError(400, "Please choose a level.");
    if (today > logWindow(runDays(drawDate)[0]!).closes) {
      throw new HttpError(409, "This run has closed, so its level can no longer change.");
    }
    person.levels[drawDate] = body.level;
    await putPerson(env.KV, person);
    return json(200, await myState(env, person));
  }

  if (method === "POST" && pathname === "/api/entries") {
    const body = await readBody(request);
    const date = body.date;
    if (!isDate(date) || !canLog(date, today)) {
      throw new HttpError(409, "Runs can be logged on the day and until the end of the next day.");
    }
    const km = amount(body.km, 200);
    const min = amount(body.min, 1440);
    if (km === 0 && min === 0) throw new HttpError(400, "Please enter a distance or a time.");
    if (person.entries.length >= MAX_ENTRIES) throw new HttpError(409, "You have logged the maximum number of runs.");
    person.entries.push({ id: crypto.randomUUID(), date, km, min, source: "manual" });
    await putPerson(env.KV, person);
    return json(201, await myState(env, person));
  }

  const entryMatch = pathname.match(/^\/api\/entries\/([\w-]{1,64})$/);
  if (method === "DELETE" && entryMatch) {
    const entry = person.entries.find((e) => e.id === entryMatch[1]);
    if (!entry) throw new HttpError(404, "That run was not found.");
    if (!canLog(entry.date, today)) throw new HttpError(409, "This run has closed, so it can no longer be undone.");
    person.entries = person.entries.filter((e) => e !== entry);
    await putPerson(env.KV, person);
    return json(200, await myState(env, person));
  }

  if (pathname === "/api/strava") {
    if (method === "GET") {
      if (!(await isConnected(env, person.id))) return json(200, { connected: false });
      try {
        return json(200, { connected: true, activities: await recentActivities(env, person.id, today) });
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        return json(200, { connected: await isConnected(env, person.id), error: error.message });
      }
    }
    if (method === "DELETE") {
      await disconnect(env, person.id);
      return json(200, await myState(env, (await getPerson(env.KV, person.id)) ?? person));
    }
  }

  if (method === "POST" && pathname === "/api/strava/connect") {
    return json(200, await startAuth(env, request, "connect", person.id));
  }

  if (method === "POST" && pathname === "/api/strava/publish") {
    const body = await readBody(request);
    if (typeof body.activityId !== "number") throw new HttpError(400, "Please choose a run.");
    await publish(env, person, body.activityId, today);
    return json(201, await myState(env, person));
  }

  if (method === "GET" && pathname === "/api/leaderboard") {
    const [people, draws] = await Promise.all([listPeople(env.KV), getDraws(env.KV)]);
    const rows = rank(
      people.map((p) => {
        const score = scorePerson(p, draws, today);
        return {
          name: p.name,
          me: p.id === person.id,
          completed: score.completed,
          totalKm: score.totalKm,
          days: Object.fromEntries(score.targets.map((t) => [t.drawDate, t.status])),
        };
      }),
    );
    return json(200, { today, draws, rows });
  }

  const drawMatch = pathname.match(/^\/api\/draws\/(\d{4}-\d{2}-\d{2})$/);
  if (method === "PUT" && drawMatch) {
    if (!isAdmin(env, person)) throw new HttpError(403, "Only the organiser can enter cards.");
    const body = await readBody(request);
    if (!isCard(body.card)) throw new HttpError(400, "Please choose a card.");
    const draws = await getDraws(env.KV);
    const check = checkDraw(body.card, drawMatch[1]!, draws, today);
    if (!check.ok) throw new HttpError(409, DRAW_MESSAGES[check.reason]);
    draws[drawMatch[1]!] = body.card;
    await putDraws(env.KV, draws);
    return json(200, { draws });
  }

  throw new HttpError(404, "Not found.");
}

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Strava calls these directly (a browser redirect and a server webhook), so they have no Origin.
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/api/strava/callback" && request.method === "GET") return callback(env, request);
    if (pathname === "/api/strava/webhook") {
      if (request.method === "GET") return verifyWebhook(env, request);
      if (request.method === "POST") {
        // Strava does not sign events, so the subscription's callback URL carries the verify token as ?key=.
        const key = searchParams.get("key") ?? "";
        if (!env.STRAVA_WEBHOOK_VERIFY_TOKEN || !(await sameSecret(key, env.STRAVA_WEBHOOK_VERIFY_TOKEN))) {
          return new Response(null, { status: 403 });
        }
        try {
          const text = await request.text();
          if (text.length <= MAX_BODY) await webhookEvent(env, JSON.parse(text));
        } catch {
          console.error("Webhook event could not be handled");
        }
        return new Response(null, { status: 200 });
      }
    }

    const origin = request.headers.get("Origin") ?? "";
    const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
    const cors: Record<string, string> = allowed.includes(origin)
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "86400",
          Vary: "Origin",
        }
      : {};

    let response: Response;
    if (!cors["Access-Control-Allow-Origin"]) response = json(403, { error: "Origin not allowed." });
    else if (request.method === "OPTIONS") response = new Response(null, { status: 204 });
    else if (!env.SESSION_SIGNING_KEY || env.SESSION_SIGNING_KEY.length < 32) {
      response = json(500, { error: "The server is not set up yet." });
    } else {
      try {
        response = await route(request, env);
      } catch (error) {
        if (error instanceof HttpError) response = json(error.status, { error: error.message });
        else {
          // Log the error type only: messages can echo request data.
          console.error("Unhandled error", error instanceof Error ? error.name : typeof error);
          response = json(500, { error: "Something went wrong. Please try again." });
        }
      }
    }
    for (const [key, value] of Object.entries({ ...SECURITY_HEADERS, ...cors })) {
      response.headers.set(key, value);
    }
    return response;
  },
};
