"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { JD_PRESETS } from "@/lib/jd/presets";

type JDItem = {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
};

export default function JDPage() {
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);

  const [list, setList] = useState<JDItem[]>([]);
  const [activeId, setActiveId] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formContent, setFormContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const activeItem = list.find((item) => item.id === activeId) ?? null;

  const loadJDList = useCallback(async () => {
    const { data, error: queryError } = await supabase
      .from("job_descriptions")
      .select("id, title, content, updated_at")
      .order("updated_at", { ascending: false });
    if (queryError) {
      throw queryError;
    }

    const next = ((data ?? []) as Array<{
      id: string;
      title: string;
      content: string | null;
      updated_at: string;
    }>).map((item) => ({
      id: item.id,
      title: item.title,
      content: item.content || "",
      updatedAt: item.updated_at,
    }));
    setList(next);
    if (next.length === 0) {
      setActiveId("");
      setFormTitle("");
      setFormContent("");
      return;
    }

    const selected = next.find((item) => item.id === activeId) ?? next[0];
    setActiveId(selected.id);
    setFormTitle(selected.title);
    setFormContent(selected.content);
  }, [activeId, supabase]);

  useEffect(() => {
    let alive = true;
    const bootstrap = async () => {
      setLoading(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          window.location.href = "/login?next=/jd";
          return;
        }
        await loadJDList();
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "加载 JD 失败");
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    };
    void bootstrap();
    return () => {
      alive = false;
    };
  }, [loadJDList, supabase]);

  const onSaveJD = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextTitle = formTitle.trim() || "未命名 JD";
    const nextContent = formContent.trim();
    if (!nextContent) {
      setError("JD 内容不能为空");
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      if (activeItem) {
        const { error: updateError } = await supabase
          .from("job_descriptions")
          .update({ title: nextTitle, content: nextContent })
          .eq("id", activeItem.id);
        if (updateError) throw updateError;
        setSuccess("JD 已更新");
      } else {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError || !user) {
          throw new Error("未登录或会话失效，请重新登录");
        }
        const { data, error: insertError } = await supabase
          .from("job_descriptions")
          .insert({ user_id: user.id, title: nextTitle, content: nextContent })
          .select("id")
          .single();
        if (insertError) throw insertError;
        setActiveId((data as { id: string }).id);
        setSuccess("JD 已创建");
      }
      await loadJDList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存 JD 失败");
    } finally {
      setSaving(false);
    }
  };

  const onNewJD = () => {
    setActiveId("");
    setFormTitle("");
    setFormContent("");
    setError("");
    setSuccess("");
  };

  const onDeleteJD = async () => {
    if (!activeItem) return;
    setDeleting(true);
    setError("");
    setSuccess("");
    try {
      const { error: deleteError } = await supabase
        .from("job_descriptions")
        .delete()
        .eq("id", activeItem.id);
      if (deleteError) throw deleteError;

      const rest = list.filter((item) => item.id !== activeItem.id);
      const nextActive = rest[0] ?? null;
      setList(rest);
      setActiveId(nextActive?.id || "");
      setFormTitle(nextActive?.title || "");
      setFormContent(nextActive?.content || "");
      setSuccess("JD 已删除");
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除 JD 失败");
    } finally {
      setDeleting(false);
    }
  };

  const applyPreset = (title: string, content: string) => {
    setFormTitle(title);
    setFormContent(content);
    setError("");
    setSuccess("");
  };

  return (
    <main className="page-shell">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <h1 className="section-title">岗位 JD</h1>
      </div>

      <p className="section-desc" style={{ marginBottom: 16 }}>
        左侧是常见岗位 JD 模板，右侧可维护你自己的 JD 文档。
      </p>

      <section className="split-layout-wide">
        <aside className="surface-card" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <strong>常见岗位模板</strong>
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
              {JD_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.title, preset.content)}
                  className="btn btn-secondary"
                  style={{ textAlign: "left", padding: "8px 10px" }}
                >
                  {preset.title}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong>我的 JD</strong>
              <button type="button" onClick={onNewJD} className="btn btn-secondary" style={{ padding: "6px 10px" }}>
                新建
              </button>
            </div>
            {loading ? (
              <p style={{ opacity: 0.7, fontSize: 14 }}>加载中…</p>
            ) : list.length === 0 ? (
              <p style={{ opacity: 0.7, fontSize: 14 }}>还没有自定义 JD。</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {list.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveId(item.id);
                      setFormTitle(item.title);
                      setFormContent(item.content);
                    }}
                    style={{
                      textAlign: "left",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: 8,
                      cursor: "pointer",
                      background: item.id === activeId ? "var(--primary-soft)" : "rgba(255,255,255,0.02)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>{item.title}</div>
                    <div style={{ fontSize: 12, opacity: 0.75 }}>
                      {new Date(item.updatedAt).toLocaleString()}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        <section className="surface-card" style={{ padding: 12, minHeight: 560 }}>
          <form onSubmit={onSaveJD} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <input
              value={formTitle}
              onChange={(event) => setFormTitle(event.target.value)}
              placeholder="JD 标题"
              className="form-control"
            />
            <textarea
              value={formContent}
              onChange={(event) => setFormContent(event.target.value)}
              placeholder="输入 JD 描述..."
              className="form-control"
              style={{ width: "100%", minHeight: 460, lineHeight: 1.5 }}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" disabled={saving} className="btn btn-primary" style={{ padding: "9px 14px" }}>
                {saving ? "保存中..." : "保存 JD"}
              </button>
              <button type="button" disabled={!activeItem || deleting} onClick={onDeleteJD} className="btn btn-secondary" style={{ padding: "9px 14px" }}>
                {deleting ? "删除中..." : "删除 JD"}
              </button>
            </div>
          </form>
        </section>
      </section>

      {error ? <p className="status-error" style={{ marginTop: 12 }}>{error}</p> : null}
      {success ? <p className="status-success" style={{ marginTop: 12 }}>{success}</p> : null}
    </main>
  );
}

