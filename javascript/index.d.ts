/** pinnapi — real-time Pinnacle odds & drop alerts. https://pinnapi.com */

export declare const DEFAULT_BASE_URL: string;

/** Dropping-odds sport ids accepted by every endpoint's sportId param. */
export declare const SPORTS: Readonly<{
  soccer: 1; tennis: 2; basketball: 3; hockey: 4; football: 5; baseball: 6;
  rugby: 7; mma: 8; boxing: 9; other: 10; esports: 11; golf: 12; cricket: 13;
}>;

export declare class PinnapiError extends Error {
  status: number | null;
  payload: unknown;
}
export declare class AuthError extends PinnapiError {}
export declare class RateLimitError extends PinnapiError {
  /** Seconds until the rate-limit window resets (if the server provided it). */
  retryAfter: number | null;
}

export interface ClientOptions {
  /** Override for self-hosted/proxy setups. Default "https://pinnapi.com". */
  baseUrl?: string;
  /** REST request timeout in milliseconds. Default 15000. */
  timeoutMs?: number;
  /** Custom fetch implementation (testing / proxies). */
  fetch?: typeof fetch;
}

/** A single odds-drop alert from the SSE streams / drops buffer. */
export interface Drop {
  ts?: number;
  event_id?: number;
  sport_name?: string | null;
  league?: string | null;
  home?: string | null;
  away?: string | null;
  market?: string;
  period?: number;
  side?: string | null;
  points?: number | null;
  from?: number;
  to?: number;
  from_price?: number;
  to_price?: number;
  drop_pct?: number;
  nvp?: number | null;
  [key: string]: unknown;
}

export interface StreamDropsOptions {
  /** "live" (default) → /odds-drop; "prematch" → /odds-drop-prematch. */
  mode?: "live" | "prematch";
  /** Drop threshold in percent (server default 5, floor 1). */
  minDrop?: number;
  /** Prematch only: hold an alert N seconds and re-verify before sending. */
  recheck?: number;
  /** Auto-reconnect on transient network errors. Default true. */
  reconnect?: boolean;
  /** Delay between reconnect attempts in ms. Default 3000. */
  backoffMs?: number;
  /** Abort to stop the stream cleanly. */
  signal?: AbortSignal;
}

export declare class Client {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  constructor(apiKey: string, opts?: ClientOptions);

  /** Live (default) or prematch markets for one sport. GET /kit/v1/markets */
  markets(opts: { sportId: number; eventType?: "live" | "prematch"; since?: number }): Promise<any>;
  /** Single live event by id. GET /kit/v1/details */
  details(eventId: number): Promise<any>;
  /** All prematch fixtures for a sport. GET /kit/v1/prematch/fixtures */
  prematchFixtures(opts: { sportId: number; since?: number }): Promise<any>;
  /** Full markets for one prematch event. GET /kit/v1/prematch/markets */
  prematchMarkets(eventId: number): Promise<any>;
  /** Compact line view for one prematch event. GET /kit/v1/prematch/lines */
  prematchLines(eventId: number, opts?: { marketType?: string }): Promise<any>;
  /** Recent dropping-odds events (queryable buffer). GET /api/drops */
  drops(opts?: {
    mode?: "live" | "prematch";
    sportId?: number;
    minDropPct?: number;
    maxDropPct?: number;
    maxAgeSec?: number;
    liveOnly?: boolean;
    markets?: string[] | string;
    periods?: number[] | string;
    limit?: number;
  }): Promise<{ total: number; drops: Drop[]; meta: any }>;
  /** Service status. GET /health */
  health(): Promise<any>;
  /** Public liveness probe (no auth). GET /ping → "ok" */
  ping(): Promise<string>;
  /** Real-time odds-drop alerts over Server-Sent Events. */
  streamDrops(opts?: StreamDropsOptions): AsyncGenerator<Drop, void, void>;
}
