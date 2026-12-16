/** Why a provider could not answer. Each reason rests it for a different time. */
export type FailureKind = "rate" | "quota" | "key" | "blocked" | "down" | "network" | "other";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** First rest and longest rest per reason; repeated failures double the first up to the longest. */
const REST: Record<FailureKind, readonly [number, number]> = {
  rate: [MINUTE, 30 * MINUTE],
  quota: [6 * HOUR, 6 * HOUR],
  key: [12 * HOUR, 12 * HOUR],
  blocked: [30 * MINUTE, 4 * HOUR],
  down: [MINUTE, 10 * MINUTE],
  network: [30_000, 10 * MINUTE],
  other: [0, 0],
};
const MAX_RETRY_AFTER = HOUR;
const JITTER = 0.2;

const WORDS: Record<FailureKind, string> = {
  rate: "too many requests, it asked us to wait",
  quota: "its account is out of credit",
  key: "its key was rejected",
  blocked: "it refused the request",
  down: "the service is down",
  network: "could not connect",
  other: "the request failed",
};

export class ProviderFailure extends Error {
  constructor(readonly kind: FailureKind, message: string = WORDS[kind], readonly retryAfterMs?: number) {
    super(message);
    this.name = "ProviderFailure";
  }
}

export interface Rest { until: number; kind: FailureKind; message: string }

/** Rests a provider after a failure so it is not hammered, and forgets the failure once it answers. */
export class ProviderCooldowns {
  private readonly resting = new Map<string, Rest & { strikes: number }>();
  private readonly now: () => number;
  private readonly random: () => number;
  /** The last provider that answered a search, for the setup report. */
  lastAnswer: { provider: string; at: number } | null = null;

  constructor(options: { now?: () => number; random?: () => number } = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
  }

  time(): number { return this.now(); }

  blocked(provider: string): Rest | null {
    const rest = this.resting.get(provider);
    return rest && rest.until > this.now() ? rest : null;
  }

  /** Every provider resting now. */
  all(): Array<Rest & { provider: string }> {
    return [...this.resting].filter(([provider]) => this.blocked(provider)).map(([provider, rest]) => ({ provider, ...rest }));
  }

  fail(provider: string, kind: FailureKind, retryAfterMs?: number, message: string = WORDS[kind]): void {
    const [first, longest] = REST[kind];
    if (!first) return;
    const previous = this.resting.get(provider);
    const strikes = previous?.kind === kind ? previous.strikes + 1 : 1;
    const backoff = Math.min(longest, first * 2 ** (strikes - 1)) * (1 + JITTER * (this.random() * 2 - 1));
    // A provider that names its own wait is believed, within reason.
    const wait = retryAfterMs === undefined ? backoff : Math.min(MAX_RETRY_AFTER, Math.max(1_000, retryAfterMs));
    this.resting.set(provider, { until: this.now() + wait, kind, message, strikes });
  }

  succeed(provider: string): void { this.resting.delete(provider); }
}

/** One set for the whole process: search and page reading share the reader's allowance. */
export const sharedCooldowns = new ProviderCooldowns();

function retryAfter(response: Response): number | undefined {
  const value = response.headers.get("retry-after")?.trim();
  if (!value) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? ms : undefined;
}

/** What a failed response means. The body is read for its reason and never repeated: it can echo the request. */
export async function responseFailure(response: Response, keyed: boolean): Promise<ProviderFailure> {
  const { status } = response;
  const body = keyed ? (await response.text().catch(() => "")).slice(0, 4_000) : "";
  if (status === 402 || (status === 429 && /insufficient_quota|exceeded your current quota/i.test(body))) return new ProviderFailure("quota");
  if (status === 429) return new ProviderFailure("rate", undefined, retryAfter(response));
  if (keyed && (status === 401 || status === 403 || (status === 422 && /token|api.?key/i.test(body)))) return new ProviderFailure("key");
  if (status === 401 || status === 403) return new ProviderFailure("blocked");
  if (status >= 500) return new ProviderFailure("down", undefined, retryAfter(response));
  return new ProviderFailure("other", `the request failed (HTTP ${status})`);
}

export function asFailure(error: unknown): ProviderFailure {
  if (error instanceof ProviderFailure) return error;
  const name = error instanceof Error ? error.name : "";
  if (name === "AbortError" || name === "TimeoutError") return new ProviderFailure("network", "took too long to answer");
  if (error instanceof SyntaxError) return new ProviderFailure("other", "sent back something unreadable");
  return new ProviderFailure("network");
}
