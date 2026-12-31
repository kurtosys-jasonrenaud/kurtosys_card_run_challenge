/**
 * Strava: the only way to join and sign in, private progress, and adding chosen runs to the leaderboard.
 * Tokens are encrypted at rest. Only the fields below are kept, for at most 10 minutes,
 * and never maps or GPS. Nothing from Strava is logged.
 *
 * KV keys (all separate from person records):
 *   strava:<personId>        StravaLink (encrypted tokens)
 *   athlete:<athleteId>      person id, kept after disconnecting so the person can sign in again
 *   strava-cache:<personId>  Activity[] for the open days, expires after 10 minutes
 *   oauth:<state>            pending sign-in, expires after 10 minutes, single use
 *   login:<hash>             one-time code after Strava sign-in, expires after 2 minutes
 */
import { addDays, canLog, countsForLevel, startOfDay } from "@card-run/shared/rules";
import { levelOn } from "@card-run/shared/score";
import { fromBase64Url, randomCode, sha256, toBase64Url } from "./auth.ts";
import { HttpError } from "./http.ts";
import { type Person, getPerson, newPerson, putPerson } from "./store.ts";

export interface StravaEnv {
  KV: KVNamespace;
  STRAVA_CLIENT_ID: string;
  STRAVA_CLIENT_SECRET: string;
  TOKEN_ENC_KEY: string;
  STRAVA_WEBHOOK_VERIFY_TOKEN: string;
  SITE_URL: string;
  /** Override for tests. Defaults to https://www.strava.com */
  STRAVA_API?: string;
}

export interface Activity {
  id: number;
  date: string;
  type: string;
  km: number;
  min: number;
}

interface StravaLink {
  athleteId: number;
  access: string;
  refresh: string;
  expiresAt: number;
}

const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];
const WALK_TYPES = ["Walk", "Hike"];
const SCOPE = "activity:read";

export const MESSAGES = {
  busy: "Strava is busy right now. Try again in a few minutes, or log your run by hand.",
  limit: "Strava has reached the number of people this app can connect. You can still log your runs by hand.",
  ended: "Your Strava connection has ended. Connect again from the You section.",
  failed: "Strava could not be reached. Try again later, or log your run by hand.",
};

const api = (env: StravaEnv) => env.STRAVA_API || "https://www.strava.com";

// Encryption: AES-GCM with a 256-bit key from TOKEN_ENC_KEY (base64).

const aesKey = (env: StravaEnv) => {
  const raw = Uint8Array.from(atob(env.TOKEN_ENC_KEY), (c) => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 bytes");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
};

async function seal(env: StravaEnv, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), new TextEncoder().encode(text));
  return `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(data))}`;
}

async function unseal(env: StravaEnv, sealed: string) {
  const [iv, data] = sealed.split(".");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv!) },
    await aesKey(env),
    fromBase64Url(data!),
  );
  return new TextDecoder().decode(plain);
}

// Storage

const getLink = (env: StravaEnv, personId: string) => env.KV.get<StravaLink>(`strava:${personId}`, "json");

async function saveTokens(env: StravaEnv, personId: string, athleteId: number, tokens: TokenResponse) {
  const link: StravaLink = {
    athleteId,
    access: await seal(env, tokens.access_token),
    refresh: await seal(env, tokens.refresh_token),
    expiresAt: tokens.expires_at,
  };
  await env.KV.put(`strava:${personId}`, JSON.stringify(link));
}

/** Deletes tokens, cached activities and runs published from Strava. */
export async function forget(env: StravaEnv, personId: string) {
  await Promise.all([env.KV.delete(`strava:${personId}`), env.KV.delete(`strava-cache:${personId}`)]);
  const person = await getPerson(env.KV, personId);
  if (person && person.entries.some((e) => e.source === "strava")) {
    person.entries = person.entries.filter((e) => e.source !== "strava");
    await putPerson(env.KV, person);
  }
}

// Strava calls

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number };
}

async function tokenRequest(env: StravaEnv, params: Record<string, string>): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetch(`${api(env)}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }),
    });
  } catch {
    throw new HttpError(502, MESSAGES.failed);
  }
  if (response.status === 429) throw new HttpError(503, MESSAGES.busy);
  if (response.status === 403) throw new HttpError(403, MESSAGES.limit);
  if (response.status === 400 || response.status === 401) throw new HttpError(409, MESSAGES.ended);
  if (!response.ok) throw new HttpError(502, MESSAGES.failed);
  return response.json();
}

/** A valid access token, refreshed and re-saved when Strava rotates it. */
async function accessToken(env: StravaEnv, personId: string): Promise<string> {
  const link = await getLink(env, personId);
  if (!link) throw new HttpError(409, MESSAGES.ended);
  if (link.expiresAt - 60 > Date.now() / 1000) return unseal(env, link.access);
  try {
    const tokens = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: await unseal(env, link.refresh) });
    await saveTokens(env, personId, link.athleteId, tokens);
    return tokens.access_token;
  } catch (error) {
    if (error instanceof HttpError && error.message === MESSAGES.ended) await forget(env, personId);
    throw error;
  }
}

async function apiGet<T>(env: StravaEnv, personId: string, path: string): Promise<T> {
  const token = await accessToken(env, personId);
  let response: Response;
  try {
    response = await fetch(`${api(env)}/api/v3${path}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new HttpError(502, MESSAGES.failed);
  }
  if (response.status === 429) throw new HttpError(503, MESSAGES.busy);
  if (response.status === 401) {
    await forget(env, personId);
    throw new HttpError(409, MESSAGES.ended);
  }
  if (!response.ok) throw new HttpError(502, MESSAGES.failed);
  return response.json();
}

interface SummaryActivity {
  id: number;
  sport_type?: string;
  type?: string;
  distance: number;
  moving_time: number;
  start_date_local: string;
}

/** Runs and walks on the days that can still be logged, fetched at most every 10 minutes. */
export async function recentActivities(env: StravaEnv, personId: string, today: string): Promise<Activity[]> {
  const cached = await env.KV.get<Activity[]>(`strava-cache:${personId}`, "json");
  if (cached) return cached;
  const after = startOfDay(addDays(today, -2));
  const before = startOfDay(addDays(today, 1));
  const raw = await apiGet<SummaryActivity[]>(env, personId, `/athlete/activities?after=${after}&before=${before}&per_page=100`);
  const activities = raw
    .map((a) => ({
      id: a.id,
      date: a.start_date_local.slice(0, 10),
      type: a.sport_type ?? a.type ?? "",
      km: Math.round(a.distance / 10) / 100,
      min: Math.round(a.moving_time / 6) / 10,
    }))
    .filter((a) => RUN_TYPES.includes(a.type) || WALK_TYPES.includes(a.type));
  await env.KV.put(`strava-cache:${personId}`, JSON.stringify(activities), { expirationTtl: 600 });
  return activities;
}

// OAuth

export async function startAuth(env: StravaEnv, request: Request, mode: "connect" | "signin", personId?: string) {
  if (!env.STRAVA_CLIENT_ID) throw new HttpError(503, "Strava is not set up yet.");
  const state = randomCode();
  await env.KV.put(`oauth:${state}`, JSON.stringify({ mode, personId }), { expirationTtl: 600 });
  const url = new URL(`${api(env)}/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID,
    response_type: "code",
    redirect_uri: `${new URL(request.url).origin}/api/strava/callback`,
    approval_prompt: "auto",
    scope: SCOPE,
    state,
  }).toString();
  return { url: url.toString() };
}

/** Handles Strava's redirect back, then sends the person to the site with a result. */
export async function callback(env: StravaEnv, request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const back = (result: string, code?: string) =>
    Response.redirect(`${env.SITE_URL}#strava=${result}${code ? `&code=${code}` : ""}`, 302);

  const state = params.get("state") ?? "";
  const pending = state ? await env.KV.get<{ mode: "connect" | "signin"; personId?: string }>(`oauth:${state}`, "json") : null;
  if (!pending) return back("expired");
  await env.KV.delete(`oauth:${state}`);

  if (params.get("error")) return back("denied");
  const granted = (params.get("scope") ?? "").split(",");
  if (!granted.includes(SCOPE) && !granted.includes("activity:read_all")) return back("missing-scope");

  let tokens: TokenResponse;
  try {
    tokens = await tokenRequest(env, { grant_type: "authorization_code", code: params.get("code") ?? "" });
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "";
    return back(message === MESSAGES.limit ? "limit" : message === MESSAGES.busy ? "busy" : "failed");
  }
  const athleteId = tokens.athlete?.id;
  if (!athleteId) return back("failed");
  const ownerId = await env.KV.get(`athlete:${athleteId}`);
  const owner = ownerId ? await getPerson(env.KV, ownerId) : null;

  if (pending.mode === "connect" && pending.personId) {
    if (owner && owner.id !== pending.personId) return back("taken");
    const person = owner ?? (await getPerson(env.KV, pending.personId));
    if (!person) return back("expired");
    await link(env, person, athleteId, tokens);
    return back("connected");
  }

  // Sign in. A Strava account seen for the first time joins as a new person.
  const person = owner ?? newPerson(athleteId);
  await link(env, person, athleteId, tokens);
  const code = randomCode();
  await env.KV.put(`login:${await sha256(code)}`, person.id, { expirationTtl: 120 });
  return back("signed-in", code);
}

/** Ties a Strava account to a person and saves its tokens. */
async function link(env: StravaEnv, person: Person, athleteId: number, tokens: TokenResponse) {
  if (person.athleteId !== athleteId) {
    if (person.athleteId) await env.KV.delete(`athlete:${person.athleteId}`);
    person.athleteId = athleteId;
  }
  await putPerson(env.KV, person);
  await env.KV.put(`athlete:${athleteId}`, person.id);
  await saveTokens(env, person.id, athleteId, tokens);
  await env.KV.delete(`strava-cache:${person.id}`);
}

/** Swaps the one-time code from a Strava sign-in for the person's id. Single use. */
export async function redeemLogin(env: StravaEnv, code: string): Promise<string | null> {
  const key = `login:${await sha256(code)}`;
  const personId = await env.KV.get(key);
  if (personId) await env.KV.delete(key);
  return personId;
}

async function revoke(env: StravaEnv, token: string) {
  try {
    await fetch(`${api(env)}/oauth/deauthorize`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ access_token: token }),
    });
  } catch {
    // Strava may be down. The tokens are deleted either way.
  }
}

/** Revokes access at Strava, then deletes everything from Strava. */
export async function disconnect(env: StravaEnv, personId: string) {
  if (await getLink(env, personId)) {
    try {
      await revoke(env, await accessToken(env, personId));
    } catch {
      // An expired or revoked token needs no revoking.
    }
  }
  await forget(env, personId);
}

export const isConnected = async (env: StravaEnv, personId: string) => Boolean(await getLink(env, personId));

/** Adds one of my recent Strava runs to my leaderboard runs. */
export async function publish(env: StravaEnv, person: Person, activityId: number, today: string) {
  const activity = (await recentActivities(env, person.id, today)).find((a) => a.id === activityId);
  if (!activity) throw new HttpError(404, "That activity was not found on Strava.");
  if (!canLog(activity.date, today)) throw new HttpError(409, "That run is outside the days you can log.");
  if (!countsForLevel(activity.type, levelOn(person, activity.date))) {
    throw new HttpError(409, "Only runs count at this level. Walks and hikes count for walk or jog.");
  }
  if (person.entries.some((e) => e.activityId === activityId)) throw new HttpError(409, "That run is already added.");
  person.entries.push({
    id: crypto.randomUUID(),
    date: activity.date,
    km: activity.km,
    min: activity.min,
    source: "strava",
    activityId,
  });
  await putPerson(env.KV, person);
}

// Webhook: deauthorisation and deleted activities.

export function verifyWebhook(env: StravaEnv, request: Request): Response {
  const params = new URL(request.url).searchParams;
  const valid =
    params.get("hub.mode") === "subscribe" &&
    Boolean(env.STRAVA_WEBHOOK_VERIFY_TOKEN) &&
    params.get("hub.verify_token") === env.STRAVA_WEBHOOK_VERIFY_TOKEN;
  return valid
    ? Response.json({ "hub.challenge": params.get("hub.challenge") })
    : new Response(null, { status: 403 });
}

interface WebhookEvent {
  object_type?: string;
  aspect_type?: string;
  object_id?: number;
  owner_id?: number;
  updates?: Record<string, string>;
}

export async function webhookEvent(env: StravaEnv, event: WebhookEvent) {
  const personId = event.owner_id ? await env.KV.get(`athlete:${event.owner_id}`) : null;
  if (!personId) return;
  if (event.object_type === "athlete" && event.updates?.authorized === "false") {
    await forget(env, personId);
  } else if (event.object_type === "activity" && event.aspect_type === "delete") {
    const person = await getPerson(env.KV, personId);
    if (person?.entries.some((e) => e.activityId === event.object_id)) {
      person.entries = person.entries.filter((e) => e.activityId !== event.object_id);
      await putPerson(env.KV, person);
    }
    await env.KV.delete(`strava-cache:${personId}`);
  }
}
