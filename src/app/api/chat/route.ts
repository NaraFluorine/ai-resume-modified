import { NextResponse } from "next/server";
import { DEFAULT_AI_MODEL, isAIModel } from "@/lib/chat/models";
import { INTERVIEWER_SYSTEM_PROMPT } from "@/lib/chat/prompts";
import { QUESTION_BANK } from "@/lib/questions/bank";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type Message = {
  role: "user" | "assistant";
  content: string;
};

export async function POST(req: Request) {

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "未登录或会话失效" }, { status: 401 });
    }

    const demoVipEnabled = req.headers.get("x-demo-vip") === "1";
    const { data: isVip } = await supabase.rpc("is_vip");
    const hasVipAccess = demoVipEnabled || !!isVip;

    if (!hasVipAccess) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const { count, error: countError } = await supabase
        .from("messages")
        .select("*", { count: "exact", head: true })
        .eq("role", "user")
        .gte("created_at", today.toISOString());

      if (countError) {
        console.error("Count Error", countError);
        return NextResponse.json({ error: "用量检查失败" }, { status: 500 });
      }

      const FREE_LIMIT = 10;
      if (count !== null && count >= FREE_LIMIT) {
        return NextResponse.json(
          { error: `免费额度已用尽（每日限 ${FREE_LIMIT} 次提问）。演示时可点击“开启VIP功能”解锁无限次对谈。` },
          { status: 403 },
        );
      }
    }

    const body = (await req.json()) as { messages?: Message[]; model?: string; resumeText?: string };
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length === 0) {
      return NextResponse.json({ error: "消息不能为空" }, { status: 400 });
    }

    let resumeText = body.resumeText;
    if (!resumeText) {
      const { data: profile } = await supabase.from("profiles").select("default_resume_id").eq("id", user.id).single();
      let targetId = profile?.default_resume_id;

      if (!targetId) {
        const { data: latest } = await supabase.from("resumes").select("id").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).single();
        if (latest) targetId = latest.id;
      }

      if (targetId) {
        const { data: resume } = await supabase.from("resumes").select("extracted_text").eq("id", targetId).single();
        if (resume?.extracted_text) {
          resumeText = resume.extracted_text;
        }
      }
    }
    const model = body.model && isAIModel(body.model) ? body.model : DEFAULT_AI_MODEL;
    if (!isAIModel(model)) {
      return NextResponse.json(
        { error: "模型不支持" },
        { status: 400 },
      );
    }

    let apiKey = "";
    let baseUrl = "";
    if (model === "glm-4") {
      apiKey = process.env.ZHIPU_API_KEY || "";
      baseUrl = (process.env.ZHIPU_BASE_URL || "https://open.bigmodel.cn/api/paas/v4").replace(/\/+$/, "");
    } else {
      apiKey = process.env.DEEPSEEK_API_KEY || "";
      baseUrl = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
    }

    if (!apiKey) {
        return NextResponse.json({ error: `未配置当前选中模型 (${model}) 的 API_KEY，请检查环境变量` }, { status: 500 });
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: resumeText
              ? `${INTERVIEWER_SYSTEM_PROMPT}\n\n【候选人简历上下文】\n${resumeText}\n\n${QUESTION_BANK}`
              : `${INTERVIEWER_SYSTEM_PROMPT}\n\n${QUESTION_BANK}`,
          },
          ...messages,
        ],
        temperature: 0.7,
      }),
    });

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };

    if (!response.ok) {
      const apiError = data.error?.message || "DeepSeek 请求失败";
      return NextResponse.json({ error: apiError }, { status: response.status });
    }

    const reply = data.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return NextResponse.json({ error: "AI 没有返回内容" }, { status: 502 });
    }

    return NextResponse.json({ reply });
  } catch {
    return NextResponse.json({ error: "服务异常，请稍后重试" }, { status: 500 });
  }
}
