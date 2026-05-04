type ParseInput = {
  fileName: string;
  mimeType: string;
  sourceText?: string;
};

type ParseOutput = {
  markdown: string;
  model: string;
};

const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = process.env.RESUME_PARSE_DEEPSEEK_MODEL || "deepseek-chat";

export async function parseWithDeepseek(
  input: ParseInput,
): Promise<ParseOutput> {
  if (!input.sourceText) {
    throw new Error("DeepSeek 解析仅支持可直接提取文本的文件（txt/md/csv）");
  }

  const apiKey = process.env.DEEPSEEK_API_KEY;
  const baseUrl = process.env.DEEPSEEK_BASE_URL || DEFAULT_BASE_URL;
  if (!apiKey) {
    throw new Error("未配置 DEEPSEEK_API_KEY，无法使用 DeepSeek 解析简历");
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: DEFAULT_MODEL,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "你是资深简历优化顾问。请把输入简历整理成结构化 Markdown，保留事实，不杜撰经历。必须输出纯 Markdown 文本。",
        },
        {
          role: "user",
          content: `文件名: ${input.fileName}\nMIME: ${input.mimeType}\n\n简历原文:\n${input.sourceText}`,
        },
      ],
    }),
  });

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(data.error?.message || "DeepSeek 解析失败");
  }

  const markdown = data.choices?.[0]?.message?.content?.trim();
  if (!markdown) {
    throw new Error("DeepSeek 未返回有效解析内容");
  }

  return { markdown, model: DEFAULT_MODEL };
}

