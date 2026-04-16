import { NextRequest } from "next/server";
import {
  BagsConfigError,
  fetchBagsTokenMetrics,
  normalizeSolanaMint,
} from "@/lib/bags";
import { error, success } from "@/lib/responses";

type RouteParams = { params: Promise<{ mint: string }> };

export async function GET(req: NextRequest, { params }: RouteParams) {
  const { mint: rawMint } = await params;
  const mint = normalizeSolanaMint(rawMint);
  if (!mint) return error("Invalid Solana token mint", 400);

  const cached = await import("@/lib/bags-cache")
    .then(({ findCachedBagsSnapshot }) => findCachedBagsSnapshot(mint))
    .catch(() => null);
  const includeDemoQuote = req.nextUrl.searchParams.get("quote") !== "false";
  const forceLive = req.nextUrl.searchParams.get("live") === "1";

  if (cached?.snapshot && !forceLive) {
    return success({
      ...cached.snapshot,
      cached: true,
      cache: {
        hackathon_id: cached.hackathon_id,
        hackathon_title: cached.hackathon_title,
        synced_at: cached.synced_at,
      },
    });
  }

  try {
    const metrics = await fetchBagsTokenMetrics({
      mint,
      projectUrl: cached?.project_url,
      symbol: cached?.symbol,
      includeDemoQuote,
    });

    return success({
      ...metrics,
      cache: cached
        ? {
            hackathon_id: cached.hackathon_id,
            hackathon_title: cached.hackathon_title,
            synced_at: cached.synced_at,
          }
        : null,
    });
  } catch (err) {
    if (cached?.snapshot) {
      return success({
        ...cached.snapshot,
        stale: true,
        cache: {
          hackathon_id: cached.hackathon_id,
          hackathon_title: cached.hackathon_title,
          synced_at: cached.synced_at,
        },
        live_error: err instanceof Error ? err.message : "Bags metrics unavailable",
      });
    }

    if (err instanceof BagsConfigError) {
      return error(err.message, 503, "Set BAGS_API_KEY on the server or run the admin sync after configuring it.");
    }

    return error(
      "Bags metrics unavailable",
      502,
      err instanceof Error ? err.message : "Bags SDK request failed",
    );
  }
}
