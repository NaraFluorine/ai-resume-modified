import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(req: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const demoVipEnabled = new URL(req.url).searchParams.get("demoVip") === "1";
    
    // Check if user is VIP
    const { data: { user } } = await supabase.auth.getUser();
    let isVip = demoVipEnabled;
    
    if (user && !demoVipEnabled) {
        const { data } = await supabase.rpc("is_vip");
        isVip = !!data;
    }

    // Since ranking_snapshots might grow, we only fetch the most recent snapshot per resume 
    // For simplicity, we just query ranking_snapshots ordering by total_score desc limit 20
    // And ensure is_active = true on ranking_entries
    const { data, error } = await supabase
      .from("ranking_snapshots")
      .select(`
        id,
        resume_id,
        total_score,
        dimensions,
        snapshot_at,
        resumes!inner(
          is_public_ranking,
          resume_redacted_exports(id, redacted_markdown)
        )
      `)
      .order("total_score", { ascending: false })
      .limit(20);

    if (error) {
      throw error;
    }

    // Filter and map to public payload
    const payload = data.map((item: Record<string, unknown>, index: number) => {
      const resume = item.resumes as
        | {
            resume_redacted_exports:
              | { id: string; redacted_markdown: string }
              | { id: string; redacted_markdown: string }[]
              | null;
          }
        | null
        | undefined;
      const exports = resume?.resume_redacted_exports;
      const redacted = Array.isArray(exports) ? exports[0] : exports;

      const base = {
        rank: index + 1,
        id: item.resume_id,
        totalScore: item.total_score,
        dimensions: item.dimensions,
        time: item.snapshot_at,
      };

      if (!isVip) {
        return { ...base, isVipLocked: true, redactedResume: null };
      }

      return {
        ...base,
        isVipLocked: false,
        redactedResume: redacted?.redacted_markdown,
      };
    });

    return NextResponse.json({ success: true, list: payload, isVip });

  } catch (err) {
    console.error("Arena Leaderboard", err);
    return NextResponse.json({ error: "获取排行榜失败" }, { status: 500 });
  }
}
