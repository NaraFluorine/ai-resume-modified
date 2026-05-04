import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role";

const API_KEY = process.env.DEEPSEEK_API_KEY;
const BASE_URL = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";

export async function POST(req: Request) {
  if (!API_KEY) {
    return NextResponse.json({ error: "服务器未配置 AI 密钥" }, { status: 500 });
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as { resumeId?: string };
    let resumeId = body?.resumeId;

    if (!resumeId) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("default_resume_id")
        .eq("id", user.id)
        .single();
        
      if (profile?.default_resume_id) {
        resumeId = profile.default_resume_id;
      } else {
        const { data: latest } = await supabase
          .from("resumes")
          .select("id")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();
        if (latest) {
          resumeId = latest.id;
        } else {
          return NextResponse.json({ error: "未找到任何简历，请先上传简历" }, { status: 400 });
        }
      }
    }

    const { data: resume, error: resumeErr } = await supabase
      .from("resumes")
      .select("id, extracted_text")
      .eq("id", resumeId)
      .eq("user_id", user.id)
      .single();

    if (resumeErr || !resume || !resume.extracted_text) {
      return NextResponse.json({ error: "无法加载您的简历原文或仍未解析" }, { status: 400 });
    }

    // Call DeepSeek to evaluate
    const prompt = `
你是一个极为严苛的大厂 T9 级别技术总监。请仔细审查候选人的简历，为其打分，并生成一版【完全脱敏】的匿名简历。
你必须严格输出合法的 JSON 格式。

{
  "impact": 0-100, // 业务影响与结果量化
  "technical_depth": 0-100, // 技术深度与难度
  "clarity": 0-100, // 表达清晰度与逻辑
  "overall": 0-100, // 整体评价得分
  "comment": "你的犀利点评（要求专业、直击痛点，50字内）",
  "redacted_markdown": "将该简历重新排版为结构化Markdown格式，但**必须**屏蔽掉所有可追溯候选人真实身份的隐私信息（如姓名、真实电话号码改写为138****0000，邮箱改写为***@gmail.com，所在小众非知名的公司名称可用「某一线互联网公司」替代，但不影响技术描述的真实性）"
}

候选人简历：
${resume.extracted_text}
`;

    const aiRes = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        temperature: 0.2
      }),
    });

    if (!aiRes.ok) {
        throw new Error("AI 打分服务异常");
    }

    const aiData = await aiRes.json();
    const rawContent = aiData.choices?.[0]?.message?.content || "{}";
    
    let result;
    try {
        result = JSON.parse(rawContent);
    } catch {
        // Fallback extraction
        const match = rawContent.match(/\{[\s\S]*\}/);
        if (match) {
            result = JSON.parse(match[0]);
        } else {
            throw new Error("AI 无法按照 JSON 格式输出，请重试");
        }
    }

    const totalScore = Math.round(
      (result.impact * 0.3) + 
      (result.technical_depth * 0.4) + 
      (result.clarity * 0.2) + 
      (result.overall * 0.1)
    );

    const redactedMarkdown =
      typeof result.redacted_markdown === "string"
        ? result.redacted_markdown.trim()
        : "";
    if (!redactedMarkdown) {
      throw new Error("AI 未返回脱敏简历内容，请重试");
    }

    // 1. Snapshot（表 RLS 未开放 insert 时用 service_role；已通过上文校验 resume 归属当前用户）
    const admin = createServiceRoleSupabaseClient();
    const { error: snapErr } = await admin.from("ranking_snapshots").insert({
      resume_id: resume.id,
      dimensions: {
        impact: result.impact,
        technical_depth: result.technical_depth,
        clarity: result.clarity,
        overall: result.overall,
        comment: result.comment,
      },
      total_score: totalScore,
    });

    if (snapErr) throw snapErr;

    // 2. Entries (upsert)
    const { error: entryErr } = await supabase.from("ranking_entries").upsert(
      {
        resume_id: resume.id,
        user_id: user.id,
        is_active: true,
      },
      { onConflict: "resume_id" },
    );
    if (entryErr) throw entryErr;

    // 3. Mark Resume as public
    const { error: resumePublicErr } = await supabase
      .from("resumes")
      .update({ is_public_ranking: true })
      .eq("id", resume.id);
    if (resumePublicErr) throw resumePublicErr;

    // 4. Upsert redacted resume
    const { data: existingRedacted } = await supabase
      .from("resume_redacted_exports")
      .select("id")
      .eq("resume_id", resume.id)
      .maybeSingle();
    if (existingRedacted?.id) {
      const { error: redactedUpdateErr } = await supabase
        .from("resume_redacted_exports")
        .update({
          redacted_markdown: redactedMarkdown,
          model: "deepseek-chat",
        })
        .eq("id", existingRedacted.id);
      if (redactedUpdateErr) throw redactedUpdateErr;
    } else {
      const { error: redactedInsertErr } = await supabase
        .from("resume_redacted_exports")
        .insert({
          resume_id: resume.id,
          redacted_markdown: redactedMarkdown,
          model: "deepseek-chat",
        });
      if (redactedInsertErr) throw redactedInsertErr;
    }

    return NextResponse.json({ success: true, score: totalScore, comment: result.comment });

  } catch (err) {
    console.error("Arena Sub", err);
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" &&
            err !== null &&
            "message" in err &&
            typeof (err as { message: unknown }).message === "string"
          ? (err as { message: string }).message
          : "提交打榜失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
