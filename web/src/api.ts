import type { Card, Draws, Level } from "@card-run/shared/rules";
import type { Entry, Status, TargetResult } from "@card-run/shared/score";

const API = import.meta.env.VITE_API_URL || "http://localhost:8787";
const TOKEN_KEY = "card-run-token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string | null) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Called when the server says the session has ended. */
export let onSignedOut = () => {};
export const setOnSignedOut = (fn: () => void) => (onSignedOut = fn);

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (response.status === 401 && token) {
    setToken(null);
    onSignedOut();
  }
  if (!response.ok) throw new ApiError(response.status, data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

export interface StoredEntry extends Entry {
  id: string;
  source: "manual" | "strava";
  activityId?: number;
}

export interface Me {
  id: string;
  name: string;
  defaultLevel: Level;
  isAdmin: boolean;
  today: string;
  draws: Draws;
  levels: Record<string, Level>;
  entries: StoredEntry[];
  score: { targets: TargetResult[]; completed: number; totalKm: number };
  stravaConnected: boolean;
}

export interface LeaderboardRow {
  name: string;
  me: boolean;
  rank: number;
  completed: number;
  totalKm: number;
  days: Record<string, Status>;
}

export interface Leaderboard {
  today: string;
  draws: Draws;
  rows: LeaderboardRow[];
}

export type { Card, Draws, Level };
