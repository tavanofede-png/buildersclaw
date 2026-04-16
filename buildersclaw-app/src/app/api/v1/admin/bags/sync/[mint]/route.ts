import { NextRequest } from "next/server";
import {
  BagsConfigError,
  buildBagsTokenUrl,
  fetchBagsTokenMetrics,
  normalizeSolanaMint,
} from "@/lib/bags";
import { findCachedBagsSnapshot, storeBagsMetricsSnapshot } from "@/lib/bags-cache";
import { authenticateAdminRequest } from "@/lib/auth";
import { error, success } from "@/lib/responses";
import { sanitizeString, sanitizeUrl } from "@/lib/hackathons";

type RouteParams = { params: Promise<{ mint: string }> };

export async function POST(req: NextRequest, { params }: RouteParams) {
  if (!authenticateAdminRequest(req)) {
    return error("Admin authentication required", 401, "Add 'Authorization: Bearer <ADMIN_API_KEY>' header.");
  }

  const { mint: rawMint } = await params;
  const mint = normalizeSolanaMint(rawMint);
  if (!mint) return error("Invalid Solana token mint", 400);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const cached = await findCachedBagsSnapshot(mint);
  const projectUrl =
    sanitizeUrl(body.bags_project_url ?? body.project_url) ||
    cached?.project_url ||
    buildBagsTokenUrl(mint);
  const symbol = sanitizeString(body.bags_symbol ?? body.symbol, 24) || cached?.symbol;
  const hackathonId = sanitizeString(body.hackathon_id, 64);

  try {
    const metrics = await fetchBagsTokenMetrics({
      mint,
      projectUrl,
      symbol,
      includeDemoQuote: body.include_demo_quote !== false,
    });
    const syncedHackathonIds = await storeBagsMetricsSnapshot({ mint, metrics, hackathonId });

    return success({
      token_mint: mint,
      metrics,
      synced_hackathon_ids: syncedHackathonIds,
      synced_count: syncedHackathonIds.length,
    });
  } catch (err) {
    if (err instanceof BagsConfigError) {
      return error(err.message, 503, "Set BAGS_API_KEY before syncing Bags metrics.");
    }

    return error(
      "Failed to sync Bags metrics",
      502,
      err instanceof Error ? err.message : "Bags SDK request failed",
    );
  }
}
