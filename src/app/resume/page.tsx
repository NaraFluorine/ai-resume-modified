"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

type ResumeItem = {
  id: string;
  title: string;
  fileName: string | null;
  mimeType: string | null;
  extractedText: string | null;
  createdAt: string;
  tags: string[];
};

function toBase64(buffer: ArrayBuffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function toPgByteaHex(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `\\x${hex}`;
}

function normalizeTags(raw: string) {
  return Array.from(
    new Set(
      raw
        .split(/[,，]/)
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  );
}

export default function ResumePage() {
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);

  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [activeResumeId, setActiveResumeId] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [tagInput, setTagInput] = useState("");
  const [savingTags, setSavingTags] = useState(false);

  const activeResume = resumes.find((item) => item.id === activeResumeId) ?? null;

  const loadResumes = useCallback(async () => {
    const { data, error: resumeError } = await supabase
      .from("resumes")
      .select(
        "id, title, file_name, mime_type, extracted_text, created_at, resume_tags(tag)",
      )
      .order("created_at", { ascending: false });

    if (resumeError) throw resumeError;

    const nextList = ((data ?? []) as Array<{
      id: string;
      title: string;
      file_name: string | null;
      mime_type: string | null;
      extracted_text: string | null;
      created_at: string;
      resume_tags?: Array<{ tag: string }>;
    }>).map((item) => ({
      id: item.id,
      title: item.title,
      fileName: item.file_name,
      mimeType: item.mime_type,
      extractedText: item.extracted_text,
      createdAt: item.created_at,
      tags: (item.resume_tags ?? []).map((tagItem) => tagItem.tag),
    }));

    setResumes(nextList);
    if (nextList.length === 0) {
      setActiveResumeId("");
      setTagInput("");
      return;
    }

    const selected = nextList.find((item) => item.id === activeResumeId) ?? nextList[0];
    setActiveResumeId(selected.id);
    setTagInput(selected.tags.join(", "));
  }, [activeResumeId, supabase]);

  useEffect(() => {
    let alive = true;
    const bootstrap = async () => {
      setLoading(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          window.location.href = "/login?next=/resume";
          return;
        }
        await loadResumes();
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "加载简历失败");
      } finally {
        if (alive) setLoading(false);
      }
    };
    void bootstrap();
    return () => {
      alive = false;
    };
  }, [loadResumes, supabase]);

  const onUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      setError("请先选择文件");
      return;
    }
    setUploading(true);
    setError("");
    setSuccess("");

    try {
      const fileBuffer = await file.arrayBuffer();
      const fileBase64 = toBase64(fileBuffer);

      const parseRes = await fetch("/api/resume/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          fileBase64,
        }),
      });
      const parseData = (await parseRes.json()) as {
        markdown?: string;
        provider?: string;
        model?: string;
        error?: string;
      };
      if (!parseRes.ok || !parseData.markdown) {
        throw new Error(parseData.error || "AI 解析失败");
      }

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError || !user) {
        throw new Error("未登录或会话失效，请重新登录");
      }

      const { data: insertedResume, error: insertError } = await supabase
        .from("resumes")
        .insert({
          user_id: user.id,
          title: title.trim() || file.name.replace(/\.[^.]+$/, "") || "未命名简历",
          file_name: file.name,
          mime_type: file.type || "application/octet-stream",
          file_bytes: toPgByteaHex(fileBuffer),
          extracted_text: parseData.markdown,
        })
        .select("id")
        .single();

      if (insertError) {
        throw insertError;
      }

      const tags = normalizeTags(tagInput);
      if (tags.length > 0) {
        const { error: tagError } = await supabase.from("resume_tags").insert(
          tags.map((tag) => ({
            resume_id: (insertedResume as { id: string }).id,
            tag,
          })),
        );
        if (tagError) {
          throw tagError;
        }
      }

      await loadResumes();
      const createdId = (insertedResume as { id: string }).id;
      setActiveResumeId(createdId);
      setSuccess(
        `上传并解析成功（${parseData.provider || "provider"} / ${
          parseData.model || "model"
        }）`,
      );
      setFile(null);
      setTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
    }
  };

  const onSaveTags = async () => {
    if (!activeResume) return;
    setSavingTags(true);
    setError("");
    setSuccess("");
    try {
      const nextTags = normalizeTags(tagInput);
      const { error: deleteError } = await supabase
        .from("resume_tags")
        .delete()
        .eq("resume_id", activeResume.id);
      if (deleteError) throw deleteError;

      if (nextTags.length > 0) {
        const { error: insertError } = await supabase.from("resume_tags").insert(
          nextTags.map((tag) => ({ resume_id: activeResume.id, tag })),
        );
        if (insertError) throw insertError;
      }

      setResumes((prev) =>
        prev.map((item) =>
          item.id === activeResume.id ? { ...item, tags: nextTags } : item,
        ),
      );
      setSuccess("标签已更新");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存标签失败");
    } finally {
      setSavingTags(false);
    }
  };

  return (
    <main className="page-shell">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 10, flexWrap: "wrap" }}>
        <h1 className="section-title">简历管理</h1>
      </div>

      <p className="section-desc" style={{ marginBottom: 16 }}>
        上传简历后会调用智谱 Lite 文件解析并输出 Markdown 文本，随后持久化到 Supabase。
      </p>

      <section className="split-layout-wide">
        <aside className="surface-card" style={{ padding: 12 }}>
          <form onSubmit={onUpload} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong>上传并解析</strong>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="简历标题（可选）"
              className="form-control"
            />
            <input
              type="file"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              accept=".txt,.md,.pdf,.doc,.docx"
              className="form-control"
            />
            <input
              value={tagInput}
              onChange={(event) => setTagInput(event.target.value)}
              placeholder="标签（逗号分隔，如 前端岗, 校招）"
              className="form-control"
            />
            <button type="submit" disabled={uploading} className="btn btn-primary" style={{ padding: "10px 14px" }}>
              {uploading ? "解析中..." : "上传并解析"}
            </button>
          </form>

          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
            <strong>我的简历</strong>
            {loading ? (
              <p style={{ opacity: 0.7, fontSize: 14 }}>加载中…</p>
            ) : resumes.length === 0 ? (
              <p style={{ opacity: 0.7, fontSize: 14 }}>还没有简历，先上传一份。</p>
            ) : (
              resumes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveResumeId(item.id);
                    setTagInput(item.tags.join(", "));
                  }}
                  style={{
                    textAlign: "left",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: 8,
                    cursor: "pointer",
                    background: item.id === activeResumeId ? "var(--primary-soft)" : "rgba(255,255,255,0.02)",
                    color: "var(--text-primary)",
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  <div style={{ fontSize: 12, opacity: 0.75 }}>
                    {new Date(item.createdAt).toLocaleString()}
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="surface-card" style={{ padding: 12, minHeight: 560 }}>
          {!activeResume ? (
            <p style={{ opacity: 0.7 }}>请选择左侧简历查看内容。</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <div>
                  <h2 style={{ fontSize: 20 }}>{activeResume.title}</h2>
                  <p style={{ opacity: 0.75, fontSize: 14 }}>
                    文件：{activeResume.fileName || "-"} | 类型：{activeResume.mimeType || "-"}
                  </p>
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  value={tagInput}
                  onChange={(event) => setTagInput(event.target.value)}
                  placeholder="标签（逗号分隔）"
                  className="form-control"
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={onSaveTags} disabled={savingTags} className="btn btn-secondary" style={{ padding: "8px 12px" }}>
                  {savingTags ? "保存中..." : "保存标签"}
                </button>
              </div>
              <p style={{ fontSize: 13, opacity: 0.75 }}>
                当前标签：{activeResume.tags.length > 0 ? activeResume.tags.join(" / ") : "无"}
              </p>

              <div>
                <strong>Markdown 预览</strong>
                <textarea
                  value={activeResume.extractedText || ""}
                  readOnly
                  style={{
                    marginTop: 8,
                    width: "100%",
                    minHeight: 420,
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    padding: 10,
                    background: "rgba(8,12,25,0.6)",
                    color: "var(--text-primary)",
                    lineHeight: 1.5,
                  }}
                />
              </div>
            </div>
          )}
        </section>
      </section>

      {error ? <p className="status-error" style={{ marginTop: 12 }}>{error}</p> : null}
      {success ? <p className="status-success" style={{ marginTop: 12 }}>{success}</p> : null}
    </main>
  );
}

