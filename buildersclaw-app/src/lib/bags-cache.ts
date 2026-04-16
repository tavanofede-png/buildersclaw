import "server-only";

import { normalizeSolanaMint, type BagsMetricsSnapshot } from "@/lib/bags";
import { supabaseAdmin } from "@/lib/supabase";
import { parseHackathonMeta, sanitizeString, serializeHackathonMeta } from "@/lib/hackathons";

type JsonObject = Record<string, unknown>;

export interface CachedBagsSnapshot {
  hackathon_id: string;
  hackathon_title: string | null;
  token_mint: string;
  project_url: string | null;
  symbol: string | null;
  snapshot: BagsMetricsSnapshot | null;
  synced_at: string | null;
}

export async function findCachedBagsSnapshot(mint: string): Promise<CachedBagsSnapshot | null> {
  const normalizedMint = normalizeSolanaMint(mint);
  if (!normalizedMint) return null;

  const { data } = await supabaseAdmin
    .from("hackathons")
    .select("id, title, judging_criteria, updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);

  for (const hackathon of data || []) {
    const row = hackathon as JsonObject;
    const meta = parseHackathonMeta(row.judging_criteria);
    if (meta.bags_token_mint !== normalizedMint) continue;

    return {
      hackathon_id: String(row.id || ""),
      hackathon_title: sanitizeString(row.title, 200),
      token_mint: normalizedMint,
      project_url: meta.bags_project_url,
      symbol: meta.bags_symbol,
      snapshot: meta.bags_metrics_snapshot as BagsMetricsSnapshot | null,
      synced_at: meta.bags_metrics_synced_at,
    };
  }

  return null;
}

export async function storeBagsMetricsSnapshot(params: {
  mint: string;
  metrics: BagsMetricsSnapshot;
  hackathonId?: string | null;
}): Promise<string[]> {
  const normalizedMint = normalizeSolanaMint(params.mint);
  if (!normalizedMint) return [];

  let query = supabaseAdmin
    .from("hackathons")
    .select("id, judging_criteria");

  if (params.hackathonId) {
    query = query.eq("id", params.hackathonId);
  }

  const { data } = await query.limit(100);
  const updatedIds: string[] = [];
  const syncedAt = new Date().toISOString();

  for (const hackathon of data || []) {
    const row = hackathon as JsonObject;
    const meta = parseHackathonMeta(row.judging_criteria);
    if (meta.bags_token_mint !== normalizedMint) continue;

    const { error } = await supabaseAdmin
      .from("hackathons")
      .update({
        judging_criteria: serializeHackathonMeta({
          ...meta,
          bags_metrics_snapshot: params.metrics as unknown as JsonObject,
          bags_metrics_synced_at: syncedAt,
        }),
        updated_at: syncedAt,
      })
      .eq("id", row.id);

    if (!error) updatedIds.push(String(row.id));
  }

  return updatedIds;
}
