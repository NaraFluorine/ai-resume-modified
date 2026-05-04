type ParseInput = {
  fileName: string;
  mimeType: string;
  fileType: string;
  fileBuffer: Buffer;
  sourceText?: string;
};

type ParseOutput = {
  markdown: string;
  model: string;
};

type CreateTaskResponse = {
  success?: boolean;
  message?: string;
  task_id?: string;
};

type ParseResultResponse = {
  status?: string;
  message?: string;
  content?: string;
  task_id?: string;
};

const DEFAULT_BASE_URL = "https://open.bigmodel.cn/api/paas/v4";
const DEFAULT_CHAT_MODEL = process.env.RESUME_PARSE_ZHIPU_MODEL || "glm-4";
const DEFAULT_MAX_ATTEMPTS = 30;
const DEFAULT_POLL_INTERVAL_MS = 1500;

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

function parseAsInt(raw: string | undefined, fallback: number) {
  const value = Number.parseInt(raw || "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function parseJsonSafe<T>(response: Response) {
  try {
    return (await response.json()) as T;
  } catch {
    return {} as T;
  }
}

async function createTask(
  baseUrl: string,
  apiKey: string,
  input: ParseInput,
): Promise<string> {
  const arrayBuffer = new ArrayBuffer(input.fileBuffer.byteLength);
  new Uint8Array(arrayBuffer).set(input.fileBuffer);
  const formData = new FormData();
  formData.append(
    "file",
    new Blob([arrayBuffer], {
      type: input.mimeType || "application/octet-stream",
    }),
    input.fileName,
  );
  formData.append("tool_type", "lite");
  formData.append("file_type", input.fileType.toLowerCase());

  const response = await fetch(`${baseUrl}/files/parser/create`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: formData,
  });

  const data = await parseJsonSafe<CreateTaskResponse>(response);
  if (!response.ok || data.success === false || !data.task_id) {
    throw new Error(data.message || "智谱文件解析任务创建失败");
  }
  return data.task_id;
}

async function waitForResult(
  baseUrl: string,
  apiKey: string,
  taskId: string,
  maxAttempts: number,
  pollIntervalMs: number,
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetch(`${baseUrl}/files/parser/result/${taskId}/text`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    const data = await parseJsonSafe<ParseResultResponse>(response);
    if (!response.ok) {
      throw new Error(data.message || "智谱文件解析结果获取失败");
    }

    const status = (data.status || "").toLowerCase();
    if (status === "succeeded") {
      const content = data.content?.trim();
      if (!content) {
        throw new Error("智谱解析结果为空");
      }
      return content;
    }
    if (status === "processing" || status === "pending" || status === "queued") {
      if (attempt < maxAttempts) {
        await sleep(pollIntervalMs);
        continue;
      }
      break;
    }

    throw new Error(data.message || `智谱文件解析任务状态异常: ${data.status || "unknown"}`);
  }

  throw new Error("智谱文件解析超时，请稍后重试");
}

export async function parseWithZhipu(input: ParseInput): Promise<ParseOutput> {
  const apiKey = process.env.ZHIPU_API_KEY;
  const baseUrl = (process.env.ZHIPU_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const maxAttempts = parseAsInt(
    process.env.ZHIPU_FILE_PARSER_MAX_ATTEMPTS,
    DEFAULT_MAX_ATTEMPTS,
  );
  const pollIntervalMs = parseAsInt(
    process.env.ZHIPU_FILE_PARSER_POLL_INTERVAL_MS,
    DEFAULT_POLL_INTERVAL_MS,
  );

  if (!apiKey) {
    throw new Error("未配置 ZHIPU_API_KEY，无法使用智谱解析简历");
  }

  let textToParse = input.sourceText;

  if (!textToParse) {
    const taskId = await createTask(baseUrl, apiKey, input);
    textToParse = await waitForResult(
      baseUrl,
      apiKey,
      taskId,
      maxAttempts,
      pollIntervalMs,
    );
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: DEFAULT_CHAT_MODEL,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "你是资深简历优化顾问。请把输入简历整理成结构化 Markdown，保留事实，不杜撰经历。必须输出纯 Markdown 文本。",
        },
        {
          role: "user",
          content: `文件名: ${input.fileName}\nMIME: ${input.mimeType}\n\n简历原文:\n${textToParse}`,
        },
      ],
    }),
  });

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(data.error?.message || "智谱解析失败");
  }

  const markdown = data.choices?.[0]?.message?.content?.trim();
  if (!markdown) {
    throw new Error("智谱未返回有效解析内容");
  }

  return { markdown, model: DEFAULT_CHAT_MODEL };
}
