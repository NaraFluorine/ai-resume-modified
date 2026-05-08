import { NextResponse } from "next/server";
import { DEFAULT_AI_MODEL, isAIModel } from "@/lib/chat/models";
import { resolveJdText, resolveResumeText } from "@/lib/chat/resolve-interview-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const CONTEXT_MAX_CHARS = 3200;

function truncateContext(text: string, max: number) {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n…（已截断）`;
}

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

    const body = (await req.json()) as {
      messages?: Message[];
      model?: string;
      resumeId?: string | null;
      jobDescriptionId?: string | null;
    };
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length < 2) {
      return NextResponse.json({ error: "对话内容太少，无法形成有效分析" }, { status: 400 });
    }

    const resumeResult = await resolveResumeText(supabase, user.id, {
      resumeId: body.resumeId,
      resumeText: null,
    });
    if (resumeResult.error && resumeResult.status) {
      return NextResponse.json({ error: resumeResult.error }, { status: resumeResult.status });
    }

    const jdResult = await resolveJdText(supabase, user.id, body.jobDescriptionId);
    if (jdResult.error && jdResult.status) {
      return NextResponse.json({ error: jdResult.error }, { status: jdResult.status });
    }

    const model = body.model && isAIModel(body.model) ? body.model : DEFAULT_AI_MODEL;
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
      return NextResponse.json({ error: `未配置模型 (${model}) 的 API_KEY` }, { status: 500 });
    }

    const conversationText = messages.map(m => `[${m.role === 'assistant' ? '面试官' : '候选人'}]: ${m.content}`).join('\n\n');

    const resumeBlock =
      resumeResult.resumeText && resumeResult.resumeText.length > 0
        ? `\n\n【候选人简历参考（非对话正文）】\n${truncateContext(resumeResult.resumeText, CONTEXT_MAX_CHARS)}`
        : "";
    const jdBlock =
      jdResult.jdText && jdResult.jdText.length > 0
        ? `\n\n【目标岗位 JD 参考（非对话正文）】\n${truncateContext(jdResult.jdText, CONTEXT_MAX_CHARS)}`
        : "";

    const prompt = `
你是一个资深的大厂技术总监。请阅读以下完整的面试过程记录，并给出你对候选人的最终评价。
评价时请结合所附简历与岗位 JD（若有）判断候选人是否匹配岗位要求。
你必须严格输出合法的 JSON 格式，不要输出任何 Markdown 格式包裹（不要用\`\`\`json）。

{
  "score": 0-100, // 候选人的综合得分
  "improvements": "用一到三句口语化的大白话给出你的评价与改进建议（点出技术薄弱点、项目亮点，并给具体建议，不超过 150 字）。注意：improvements 字段的字符串内容也必须是纯文本，不能出现任何 Markdown 符号（不要用 - / * / # / ** / 反引号 / 列表 / 标题 / 加粗），就像面试官当面跟人讲话那样自然说出来。"
}
${resumeBlock}${jdBlock}

面试记录如下：
${conversationText}
`;

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        temperature: 0.2,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      const apiError = data.error?.message || "AI 请求失败";
      return NextResponse.json({ error: apiError }, { status: response.status });
    }

    const rawContent = data.choices?.[0]?.message?.content || "{}";
    
    let result;
    try {
        result = JSON.parse(rawContent);
    } catch {
        const match = rawContent.match(/\\{[\\s\\S]*\\}/);
        if (match) {
            result = JSON.parse(match[0]);
        } else {
            throw new Error("模型未吐出合法 JSON");
        }
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error("Chat Analytics Error", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "生成报告异常，请稍后重试" }, { status: 500 });
  }
}
