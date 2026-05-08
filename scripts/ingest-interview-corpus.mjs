/**
 * 将面试语料写入 Supabase interview_corpus（需已执行 migration 20260505120000）。
 *
 * 输入：JSONL 文件，每行一个 JSON：
 *   { "source_type": "面经|面试题|小林coding|其他", "title": "可选", "body": "正文（必填）" }
 *
 * 环境变量：
 *   NEXT_PUBLIC_SUPABASE_URL — Supabase 项目 URL
 *   SUPABASE_SERVICE_ROLE_KEY — 服务角色密钥（绕过 RLS 写入）
 *   ZHIPU_API_KEY — 与线上一致，用于 embedding-2（1024 维）
 *   ZHIPU_BASE_URL — 可选，默认 https://open.bigmodel.cn/api/paas/v4
 *
 * 用法（仓库根目录）：
 *   node scripts/ingest-interview-corpus.mjs path/to/corpus.jsonl
 */

import { createClient } from "@supabase/supabase-js";
import { createReadStream } from "fs";
import readline from "readline";

const EMBEDDING_MODEL = "embedding-2";
const EMBEDDING_DIM = 1024;

async function embedZhipu(text, apiKey, baseUrl) {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: String(text).trim().slice(0, 8000),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `embedding HTTP ${res.status}`);
  }
  const emb = data?.data?.[0]?.embedding;
  if (!Array.isArray(emb) || emb.length !== EMBEDDING_DIM) {
    throw new Error(`unexpected embedding length: ${emb?.length}`);
  }
  return emb;
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error("用法: node scripts/ingest-interview-corpus.mjs <corpus.jsonl>");
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const zhipuKey = process.env.ZHIPU_API_KEY;
  const zhipuBase = process.env.ZHIPU_BASE_URL || "https://open.bigmodel.cn/api/paas/v4";

  if (!url || !serviceKey || !zhipuKey) {
    console.error("缺少环境变量：NEXT_PUBLIC_SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、ZHIPU_API_KEY");
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey);

  const rl = readline.createInterface({
    input: createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let lineNo = 0;
  let ok = 0;
  for await (const line of rl) {
    lineNo += 1;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    let row;
    try {
      row = JSON.parse(trimmed);
    } catch {
      console.error(`第 ${lineNo} 行 JSON 解析失败，已跳过`);
      continue;
    }

    const body = typeof row.body === "string" ? row.body.trim() : "";
    if (!body) {
      console.error(`第 ${lineNo} 行缺少 body，已跳过`);
      continue;
    }

    const sourceType = typeof row.source_type === "string" && row.source_type.trim()
      ? row.source_type.trim()
      : "其他";
    const title = typeof row.title === "string" ? row.title.trim() || null : null;
    const metadata =
      row.metadata && typeof row.metadata === "object" && row.metadata !== null
        ? row.metadata
        : {};

    try {
      const embedding = await embedZhipu(body, zhipuKey, zhipuBase);
      const { error } = await supabase.from("interview_corpus").insert({
        source_type: sourceType,
        title,
        body,
        metadata,
        embedding,
      });
      if (error) throw error;
      ok += 1;
      console.log(`已插入 ${ok} 条（最近 source_type=${sourceType}）`);
    } catch (e) {
      console.error(`第 ${lineNo} 行写入失败:`, e?.message || e);
    }
  }

  console.log(`完成，成功 ${ok} 条`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
