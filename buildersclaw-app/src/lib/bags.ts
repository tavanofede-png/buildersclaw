import "server-only";

import { BagsSDK, WRAPPED_SOL_MINT } from "@bagsfm/bags-sdk";
import { Connection, PublicKey } from "@solana/web3.js";

type JsonObject = Record<string, unknown>;

export class BagsConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BagsConfigError";
  }
}

export interface BagsCreatorSummary {
  username: string | null;
  provider: string | null;
  provider_username: string | null;
  bags_username: string | null;
  wallet: string | null;
  royalty_bps: number | null;
  is_creator: boolean;
  is_admin: boolean;
  avatar_url: string | null;
}

export interface BagsTradeQuotePreview {
  input_mint: string;
  output_mint: string;
  in_amount: string;
  out_amount: string;
  min_out_amount: string;
  price_impact_pct: string;
  slippage_bps: number;
  route_venues: string[];
  request_id: string;
}

export interface BagsPoolStateSummary {
  venues: string[];
  liquidity_usd: number | null;
  price_usd: number | null;
  market_cap_usd: number | null;
  holder_count: number | null;
  bonding_curve: number | null;
}

export interface BagsMetricsSnapshot {
  token_mint: string;
  project_url: string | null;
  symbol: string | null;
  track: "Bags API";
  lifetime_fees_lamports: number | null;
  lifetime_fees_sol: number | null;
  creators_count: number;
  creators: BagsCreatorSummary[];
  claim_stats: Array<BagsCreatorSummary & { total_claimed: string | null }> | null;
  recent_claim_events: Array<{
    wallet: string;
    is_creator: boolean;
    amount: string;
    signature: string;
    timestamp: number;
  }> | null;
  claim_events_count: number | null;
  pool_state: BagsPoolStateSummary | null;
  trade_quote_preview: BagsTradeQuotePreview | null;
  fetched_at: string;
  source: "bags-sdk";
  warnings: string[];
}

const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
const DEFAULT_DEMO_QUOTE_LAMPORTS = 1_000_000;

let sdkSingleton: BagsSDK | null = null;
let sdkKey: string | null = null;
let sdkRpcUrl: string | null = null;

function normalizeString(value: unknown, maxLen: number): string | null {
  return sanitizeString(value, maxLen);
}

function sanitizeString(value: unknown, maxLen: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  return value.trim().slice(0, maxLen) || null;
}

function sanitizeUrl(value: unknown, maxLen = 1024): string | null {
  const raw = sanitizeString(value, maxLen);
  if (!raw) return null;

  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function normalizeSolanaMint(value: unknown): string | null {
  const raw = normalizeString(value, 96);
  if (!raw) return null;

  try {
    return new PublicKey(raw).toBase58();
  } catch {
    return null;
  }
}

export function buildBagsTokenUrl(mint: string): string {
  const template = process.env.BAGS_TOKEN_URL_TEMPLATE || "https://bags.fm/{mint}";
  return template.replace("{mint}", mint);
}

export function getConfiguredBuildersClawBagsProject() {
  const tokenMint = normalizeSolanaMint(process.env.BAGS_TOKEN_MINT);
  const projectUrl = tokenMint
    ? sanitizeUrl(process.env.BAGS_PROJECT_URL) || buildBagsTokenUrl(tokenMint)
    : null;

  return {
    token_mint: tokenMint,
    project_url: projectUrl,
    symbol: normalizeString(process.env.BAGS_TOKEN_SYMBOL, 24),
    launch_tx_hash: normalizeString(process.env.BAGS_LAUNCH_TX_HASH, 128),
    track: tokenMint ? "Bags API" : null,
  };
}

function getBagsSdk() {
  const apiKey = process.env.BAGS_API_KEY;
  if (!apiKey) {
    throw new BagsConfigError("BAGS_API_KEY is not configured on the server.");
  }

  const rpcUrl = process.env.BAGS_SOLANA_RPC_URL || DEFAULT_SOLANA_RPC_URL;

  if (!sdkSingleton || sdkKey !== apiKey || sdkRpcUrl !== rpcUrl) {
    const connection = new Connection(rpcUrl, "confirmed");
    sdkSingleton = new BagsSDK(apiKey, connection, "confirmed");
    sdkKey = apiKey;
    sdkRpcUrl = rpcUrl;
  }

  return sdkSingleton;
}

function toFiniteNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toPlainObject(value: unknown): JsonObject | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as JsonObject;
}

function summarizeCreator(value: JsonObject): BagsCreatorSummary {
  return {
    username: normalizeString(value.username, 120),
    provider: normalizeString(value.provider, 64),
    provider_username: normalizeString(value.providerUsername, 120),
    bags_username: normalizeString(value.bagsUsername, 120),
    wallet: normalizeString(value.wallet, 96),
    royalty_bps: toFiniteNumber(value.royaltyBps),
    is_creator: value.isCreator === true,
    is_admin: value.isAdmin === true,
    avatar_url: sanitizeUrl(value.pfp, 512),
  };
}

function summarizeQuote(value: JsonObject, mint: string): BagsTradeQuotePreview | null {
  const inAmount = normalizeString(value.inAmount, 64);
  const outAmount = normalizeString(value.outAmount, 64);
  const minOutAmount = normalizeString(value.minOutAmount, 64) || normalizeString(value.otherAmountThreshold, 64);
  const priceImpactPct = normalizeString(value.priceImpactPct, 64);
  const requestId = normalizeString(value.requestId, 160);
  const slippageBps = toFiniteNumber(value.slippageBps);

  if (!inAmount || !outAmount || !minOutAmount || !priceImpactPct || slippageBps === null || !requestId) {
    return null;
  }

  const routePlan = Array.isArray(value.routePlan) ? value.routePlan : [];
  const routeVenues = routePlan
    .map((leg) => (toPlainObject(leg) ? normalizeString((leg as JsonObject).venue, 80) : null))
    .filter((venue): venue is string => Boolean(venue));

  return {
    input_mint: WRAPPED_SOL_MINT.toBase58(),
    output_mint: mint,
    in_amount: inAmount,
    out_amount: outAmount,
    min_out_amount: minOutAmount,
    price_impact_pct: priceImpactPct,
    slippage_bps: slippageBps,
    route_venues: [...new Set(routeVenues)].slice(0, 6),
    request_id: requestId,
  };
}

function summarizePoolState(quote: BagsTradeQuotePreview | null): BagsPoolStateSummary | null {
  if (!quote) return null;
  return {
    venues: quote.route_venues,
    liquidity_usd: null,
    price_usd: null,
    market_cap_usd: null,
    holder_count: null,
    bonding_curve: null,
  };
}

async function capture<T>(
  label: string,
  warnings: string[],
  fn: () => Promise<T>,
): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    warnings.push(`${label}: ${err instanceof Error ? err.message : "unavailable"}`);
    return null;
  }
}

export async function fetchBagsTokenMetrics(params: {
  mint: string;
  projectUrl?: string | null;
  symbol?: string | null;
  includeDemoQuote?: boolean;
}): Promise<BagsMetricsSnapshot> {
  const tokenMint = normalizeSolanaMint(params.mint);
  if (!tokenMint) throw new Error("Invalid Solana token mint.");

  const sdk = getBagsSdk();
  const publicKey = new PublicKey(tokenMint);
  const warnings: string[] = [];

  const [fees, creatorsRaw, claimStatsRaw, claimEventsRaw, quoteRaw] = await Promise.all([
    capture("lifetime fees", warnings, () => sdk.state.getTokenLifetimeFees(publicKey)),
    capture("creators", warnings, () => sdk.state.getTokenCreators(publicKey)),
    capture("claim stats", warnings, () => sdk.state.getTokenClaimStats(publicKey)),
    capture("claim events", warnings, () => sdk.state.getTokenClaimEvents(publicKey, { limit: 5 })),
    params.includeDemoQuote === false
      ? Promise.resolve(null)
      : capture("demo quote", warnings, () =>
          sdk.trade.getQuote({
            inputMint: WRAPPED_SOL_MINT,
            outputMint: publicKey,
            amount: Number(process.env.BAGS_DEMO_QUOTE_LAMPORTS || DEFAULT_DEMO_QUOTE_LAMPORTS),
            slippageMode: "auto",
          }),
        ),
  ]);

  const creators = Array.isArray(creatorsRaw)
    ? creatorsRaw.map((creator) => summarizeCreator(creator as unknown as JsonObject)).slice(0, 10)
    : [];

  const claimStats = Array.isArray(claimStatsRaw)
    ? claimStatsRaw.map((creator) => {
        const raw = creator as unknown as JsonObject;
        return {
          ...summarizeCreator(raw),
          total_claimed: normalizeString(raw.totalClaimed, 80),
        };
      }).slice(0, 10)
    : null;

  const recentClaimEvents = Array.isArray(claimEventsRaw)
    ? claimEventsRaw.map((event) => {
        const raw = event as unknown as JsonObject;
        return {
          wallet: normalizeString(raw.wallet, 96) || "",
          is_creator: raw.isCreator === true,
          amount: normalizeString(raw.amount, 80) || "0",
          signature: normalizeString(raw.signature, 128) || "",
          timestamp: toFiniteNumber(raw.timestamp) || 0,
        };
      }).filter((event) => event.wallet && event.signature)
    : null;

  const quote = quoteRaw && toPlainObject(quoteRaw)
    ? summarizeQuote(quoteRaw as unknown as JsonObject, tokenMint)
    : null;

  const feesLamports = typeof fees === "number" && Number.isFinite(fees) ? fees : null;

  return {
    token_mint: tokenMint,
    project_url: params.projectUrl || buildBagsTokenUrl(tokenMint),
    symbol: normalizeString(params.symbol, 24),
    track: "Bags API",
    lifetime_fees_lamports: feesLamports,
    lifetime_fees_sol: feesLamports === null ? null : feesLamports / 1_000_000_000,
    creators_count: creators.length,
    creators,
    claim_stats: claimStats,
    recent_claim_events: recentClaimEvents,
    claim_events_count: recentClaimEvents?.length ?? null,
    pool_state: summarizePoolState(quote),
    trade_quote_preview: quote,
    fetched_at: new Date().toISOString(),
    source: "bags-sdk",
    warnings,
  };
}
