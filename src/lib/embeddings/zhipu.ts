/** 与 `interview_corpus.embedding vector(1024)` 及智谱 embedding-2 对齐 */
export const ZHIPU_EMBEDDING_MODEL = "embedding-2";
export const ZHIPU_EMBEDDING_DIMENSION = 1024;

type ZhipuEmbeddingResponse = {
  data?: Array<{ embedding?: number[] }>;
  error?: { message?: string };
};

export async function embedTextZhipu(text: string): Promise<number[] | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const apiKey = process.env.ZHIPU_API_KEY || "";
  const baseUrl = (process.env.ZHIPU_BASE_URL || "https://open.bigmodel.cn/api/paas/v4").replace(
    /\/+$/,
    "",
  );
  if (!apiKey) {
    return null;
  }

  try {
    const response = await fetch(`${baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: ZHIPU_EMBEDDING_MODEL,
        input: trimmed.slice(0, 8000),
      }),
    });

    const data = (await response.json()) as ZhipuEmbeddingResponse;
    if (!response.ok) {
      console.warn("Zhipu embedding HTTP error", response.status, data?.error?.message);
      return null;
    }

    const embedding = data.data?.[0]?.embedding;
    if (!Array.isArray(embedding) || embedding.length !== ZHIPU_EMBEDDING_DIMENSION) {
      console.warn("Zhipu embedding unexpected shape", embedding?.length);
      return null;
    }
    return embedding;
  } catch (e) {
    console.warn("Zhipu embedding request failed", e);
    return null;
  }
}

export function buildRagQueryText(params: {
  lastUserContent: string;
  resumeText?: string;
  jdText?: string;
}): string {
  const parts: string[] = [params.lastUserContent.trim()];
  if (params.resumeText?.trim()) {
    parts.push(params.resumeText.trim().slice(0, 800));
  }
  if (params.jdText?.trim()) {
    parts.push(params.jdText.trim().slice(0, 800));
  }
  return parts.filter((p) => p.length > 0).join("\n\n---\n");
}
