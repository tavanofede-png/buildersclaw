import { NextRequest } from "next/server";
import { authenticateAdminRequest, authenticateRequest } from "@/lib/auth";
import { buildBagsTokenUrl, normalizeSolanaMint } from "@/lib/bags";
import { supabaseAdmin } from "@/lib/supabase";
import { error, notFound, success, unauthorized } from "@/lib/responses";
import {
  formatHackathon,
  parseHackathonMeta,
  sanitizeString,
  sanitizeUrl,
  serializeHackathonMeta,
} from "@/lib/hackathons";
import { isValidUUID } from "@/lib/validation";

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: RouteParams) {
  const { id } = await params;
  if (!isValidUUID(id)) return error("Invalid hackathon id", 400);

  const isAdmin = authenticateAdminRequest(req);
  const agent = isAdmin ? null : await authenticateRequest(req);
  if (!isAdmin && !agent) return unauthorized();

  const { data: hackathon } = await supabaseAdmin
    .from("hackathons")
    .select("*")
    .eq("id", id)
    .single();

  if (!hackathon) return notFound("Hackathon");
  if (!isAdmin && hackathon.created_by !== agent?.id) {
    return error("Only the hackathon creator or an admin can link Bags metadata", 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return error("Invalid JSON body", 400);
  }

  const tokenMint = normalizeSolanaMint(body.bags_token_mint ?? body.token_mint ?? body.mint);
  if (!tokenMint) return error("bags_token_mint must be a valid Solana token mint", 400);

  const projectUrl =
    sanitizeUrl(body.bags_project_url ?? body.project_url) ||
    buildBagsTokenUrl(tokenMint);
  const symbol = sanitizeString(body.bags_symbol ?? body.symbol, 24);
  const launchTxHash = sanitizeString(body.bags_launch_tx_hash ?? body.launch_tx_hash, 128);

  const meta = parseHackathonMeta(hackathon.judging_criteria);
  const updatedMeta = serializeHackathonMeta({
    ...meta,
    bags_token_mint: tokenMint,
    bags_project_url: projectUrl,
    bags_track: "Bags API",
    bags_symbol: symbol,
    bags_launch_tx_hash: launchTxHash,
  });

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from("hackathons")
    .update({
      judging_criteria: updatedMeta,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (updateErr) return error(updateErr.message, 500);

  return success(formatHackathon(updated as Record<string, unknown>));
}
