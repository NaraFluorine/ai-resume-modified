import { NextResponse } from "next/server";
import { DEFAULT_AI_MODEL, isAIModel } from "@/lib/chat/models";
import { INTERVIEWER_SYSTEM_PROMPT, JD_INTERVIEW_SUPPLEMENT } from "@/lib/chat/prompts";
import {
  assertConversationOwnedByUser,
  buildRequestTimingPromptBlock,
  fetchRecentUserMessageTimes,
} from "@/lib/chat/request-timing";
import { resolveJdText, resolveResumeText } from "@/lib/chat/resolve-interview-context";
import { buildRagQueryText, embedTextZhipu } from "@/lib/embeddings/zhipu";
import { QUESTION_BANK } from "@/lib/questions/bank";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function buildInterviewSystemContent(resumeText?: string, jdText?: string) {
  const parts: string[] = [INTERVIEWER_SYSTEM_PROMPT];
  if (resumeText) {
    parts.push(`【候选人简历上下文】\n${resumeText}`);
  }
  if (jdText) {
    parts.push(`${JD_INTERVIEW_SUPPLEMENT}\n\n【目标岗位 JD】\n${jdText}`);
  }
  parts.push(QUESTION_BANK);
  return parts.join("\n\n");
}

type Message = {
  role: "user" | "assistant";
  content: string;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function formatInterviewCorpusRagBlock(rows: unknown[]): string | null {
  const blocks: string[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const body = typeof row.body === "string" ? row.body : "";
    const st = typeof row.source_type === "string" ? row.source_type : "资料";
    if (!body.trim()) continue;
    blocks.push(`### [${blocks.length + 1}] ${st}\n${body.trim()}`);
  }
  if (blocks.length === 0) return null;
  return [
    "【参考资料（向量检索，仅供出题参考；请改写为单问，勿整段照读）】",
    "",
    blocks.join("\n\n---\n\n"),
  ].join("\n");
}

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

    const body = (await req.json()) as {
      messages?: Message[];
      model?: string;
      resumeText?: string;
      resumeId?: string | null;
      jobDescriptionId?: string | null;
      conversationId?: string | null;
    };
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length === 0) {
      return NextResponse.json({ error: "消息不能为空" }, { status: 400 });
    }

    const conversationId =
      typeof body.conversationId === "string" ? body.conversationId.trim() : "";
    if (!conversationId) {
      return NextResponse.json({ error: "缺少 conversationId" }, { status: 400 });
    }

    const convGate = await assertConversationOwnedByUser(supabase, user.id, conversationId);
    if (!convGate.ok) {
      return NextResponse.json({ error: convGate.error }, { status: convGate.status });
    }

    const resumeResult = await resolveResumeText(supabase, user.id, {
      resumeId: body.resumeId,
      resumeText: body.resumeText,
    });
    if (resumeResult.error && resumeResult.status) {
      return NextResponse.json({ error: resumeResult.error }, { status: resumeResult.status });
    }

    const jdResult = await resolveJdText(supabase, user.id, body.jobDescriptionId);
    if (jdResult.error && jdResult.status) {
      return NextResponse.json({ error: jdResult.error }, { status: jdResult.status });
    }

    const requestTimeIso = new Date().toISOString();
    const { previousUserMessageAt } = await fetchRecentUserMessageTimes(supabase, conversationId);
    const timingBlock = buildRequestTimingPromptBlock({
      requestTimeIso,
      previousUserMessageAt,
    });

    const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
    const lastUserContent = lastUserMessage?.content?.trim() ?? "";

    let ragBlock = "";
    const ragQuery = buildRagQueryText({
      lastUserContent,
      resumeText: resumeResult.resumeText ?? undefined,
      jdText: jdResult.jdText ?? undefined,
    });
    const queryEmbedding = await embedTextZhipu(ragQuery);
    if (queryEmbedding) {
      const { data: matches, error: rpcError } = await supabase.rpc("match_interview_corpus", {
        query_embedding: queryEmbedding,
        match_count: 6,
      });
      if (rpcError) {
        console.warn("match_interview_corpus", rpcError.message);
      } else if (Array.isArray(matches)) {
        const formatted = formatInterviewCorpusRagBlock(matches);
        if (formatted) ragBlock = formatted;
      }
    }

    let systemContent = buildInterviewSystemContent(resumeResult.resumeText, jdResult.jdText);
    systemContent += `\n\n${timingBlock}`;
    if (ragBlock) {
      systemContent += `\n\n${ragBlock}`;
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
            content: systemContent,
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
