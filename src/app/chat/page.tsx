"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useDemoVip } from "@/lib/demo-vip";
import {
  AI_MODELS,
  AIModel,
  DEFAULT_AI_MODEL,
  isAIModel,
} from "@/lib/chat/models";

type ChatRole = "user" | "assistant";

type Message = {
  id: string;
  role: ChatRole;
  content: string;
  sortOrder: number;
};

type Conversation = {
  id: string;
  title: string | null;
  updatedAt: string;
  meta: Record<string, unknown> | null;
};

type ConversationReport = {
  score?: string | number;
  improvements?: string;
};

const NEW_CHAT_TITLE = "新对话";

function getModelFromMeta(meta: Record<string, unknown> | null | undefined) {
  const value = meta?.preferredModel;
  return typeof value === "string" && isAIModel(value)
    ? value
    : DEFAULT_AI_MODEL;
}

function metaUuidString(meta: Record<string, unknown> | null | undefined, key: string) {
  const value = meta?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : "";
}

type ResumePick = { id: string; title: string };
type JobDescriptionPick = { id: string; title: string };

function buildConversationTitle(text: string) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return NEW_CHAT_TITLE;
  return normalized.length > 28 ? `${normalized.slice(0, 28)}...` : normalized;
}

function toConversation(row: {
  id: string;
  title: string | null;
  updated_at: string;
  meta: Record<string, unknown> | null;
}): Conversation {
  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updated_at,
    meta: row.meta,
  };
}

function toMessage(row: {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  sort_order: number;
}): Message | null {
  if (row.role !== "user" && row.role !== "assistant") {
    return null;
  }
  return {
    id: row.id,
    role: row.role,
    content: row.content ?? "",
    sortOrder: row.sort_order ?? 0,
  };
}

export default function ChatPage() {
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);
  const messageListRef = useRef<HTMLElement | null>(null);

  const [userId, setUserId] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [model, setModel] = useState<AIModel>(DEFAULT_AI_MODEL);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [editingConversationId, setEditingConversationId] = useState("");
  const [editingTitle, setEditingTitle] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [realVip, setRealVip] = useState(false);
  const { demoVipEnabled } = useDemoVip();
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [resumeList, setResumeList] = useState<ResumePick[]>([]);
  const [jdList, setJdList] = useState<JobDescriptionPick[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [selectedJobDescriptionId, setSelectedJobDescriptionId] = useState("");
  const hasVipAccess = realVip || demoVipEnabled;

  const activeConversation = useMemo(
    () => conversations.find((item) => item.id === activeConversationId) ?? null,
    [activeConversationId, conversations],
  );

  const resumeSelectOptions = useMemo(() => {
    const ids = new Set(resumeList.map((r) => r.id));
    const orphan = metaUuidString(activeConversation?.meta, "chatResumeId");
    if (orphan && !ids.has(orphan)) {
      return [{ id: orphan, title: "（已删除或不可见）" }, ...resumeList];
    }
    return resumeList;
  }, [activeConversation?.meta, resumeList]);

  const jdSelectOptions = useMemo(() => {
    const ids = new Set(jdList.map((j) => j.id));
    const orphan = metaUuidString(activeConversation?.meta, "chatJobDescriptionId");
    if (orphan && !ids.has(orphan)) {
      return [{ id: orphan, title: "（已删除或不可见）" }, ...jdList];
    }
    return jdList;
  }, [activeConversation?.meta, jdList]);

  const canSend = useMemo(
    () =>
      input.trim().length > 0 &&
      !loading &&
      !loadingMessages &&
      activeConversationId.length > 0,
    [activeConversationId, input, loading, loadingMessages],
  );

  const upsertConversation = useCallback((conversation: Conversation) => {
    setConversations((prev) => {
      const next = [conversation, ...prev.filter((item) => item.id !== conversation.id)];
      next.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
      return next;
    });
  }, []);

  const loadMessages = useCallback(async (conversationId: string) => {
    setLoadingMessages(true);
    try {
      const { data, error: messageError } = await supabase
        .from("messages")
        .select("id, role, content, sort_order, created_at")
        .eq("conversation_id", conversationId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

      if (messageError) {
        throw messageError;
      }

      const nextMessages = ((data ?? []) as Array<{
        id: string;
        role: "user" | "assistant" | "system";
        content: string;
        sort_order: number;
      }>)
        .map(toMessage)
        .filter((item): item is Message => item !== null);

      setMessages(nextMessages);
    } finally {
      setLoadingMessages(false);
    }
  }, [supabase]);

  const createConversation = useCallback(
    async (
      uid: string,
      nextModel: AIModel,
      context?: { resumeId: string; jobDescriptionId: string },
    ) => {
      const now = new Date().toISOString();
      const meta: Record<string, unknown> = { preferredModel: nextModel };
      if (context) {
        meta.chatResumeId = context.resumeId.trim() || null;
        meta.chatJobDescriptionId = context.jobDescriptionId.trim() || null;
      }
      const { data, error: createError } = await supabase
        .from("conversations")
        .insert({
          user_id: uid,
          title: NEW_CHAT_TITLE,
          meta,
          updated_at: now,
        })
        .select("id, title, updated_at, meta")
        .single();

      if (createError) throw createError;

      const conversation = toConversation(
        data as {
          id: string;
          title: string | null;
          updated_at: string;
          meta: Record<string, unknown> | null;
        },
      );
      upsertConversation(conversation);
      setActiveConversationId(conversation.id);
      setMessages([]);
      setModel(getModelFromMeta(conversation.meta));
      setSelectedResumeId(metaUuidString(conversation.meta, "chatResumeId"));
      setSelectedJobDescriptionId(metaUuidString(conversation.meta, "chatJobDescriptionId"));
      return conversation;
    },
    [supabase, upsertConversation],
  );

  const switchConversation = useCallback(async (conversation: Conversation) => {
    setError("");
    setActiveConversationId(conversation.id);
    setModel(getModelFromMeta(conversation.meta));
    setSelectedResumeId(metaUuidString(conversation.meta, "chatResumeId"));
    setSelectedJobDescriptionId(metaUuidString(conversation.meta, "chatJobDescriptionId"));
    await loadMessages(conversation.id);
  }, [loadMessages]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSend) return;

    setError("");
    const userText = input.trim();
    const nextRequestMessages = [
      ...messages.map((item) => ({ role: item.role, content: item.content })),
      { role: "user" as const, content: userText },
    ];

    setInput("");
    setLoading(true);

    try {
      const userSortOrder = messages.length;
      const { data: userMessageData, error: userInsertError } = await supabase
        .from("messages")
        .insert({
          conversation_id: activeConversationId,
          role: "user",
          content: userText,
          sort_order: userSortOrder,
          metadata: { model },
        })
        .select("id, role, content, sort_order")
        .single();

      if (userInsertError) {
        throw userInsertError;
      }

      const userMessage = toMessage(
        userMessageData as {
          id: string;
          role: "user" | "assistant" | "system";
          content: string;
          sort_order: number;
        },
      );
      if (!userMessage) {
        throw new Error("用户消息写入失败");
      }
      setMessages((prev) => [...prev, userMessage]);

      const updatedAt = new Date().toISOString();
      const shouldRename =
        (!activeConversation?.title || activeConversation.title === NEW_CHAT_TITLE) &&
        activeConversation?.meta?.manuallyRenamed !== true;
      const nextTitle = shouldRename
        ? buildConversationTitle(userText)
        : activeConversation.title;

      const { data: touchedConversation, error: touchError } = await supabase
        .from("conversations")
        .update({
          title: nextTitle,
          meta: { ...(activeConversation?.meta ?? {}), preferredModel: model },
          updated_at: updatedAt,
        })
        .eq("id", activeConversationId)
        .select("id, title, updated_at, meta")
        .single();

      if (!touchError && touchedConversation) {
        upsertConversation(
          toConversation(
            touchedConversation as {
              id: string;
              title: string | null;
              updated_at: string;
              meta: Record<string, unknown> | null;
            },
          ),
        );
      }

      const chatPayload: Record<string, unknown> = {
        messages: nextRequestMessages,
        model,
        conversationId: activeConversationId,
      };
      if (selectedResumeId.trim()) {
        chatPayload.resumeId = selectedResumeId.trim();
      }
      if (selectedJobDescriptionId.trim()) {
        chatPayload.jobDescriptionId = selectedJobDescriptionId.trim();
      }

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-demo-vip": demoVipEnabled ? "1" : "0",
        },
        body: JSON.stringify(chatPayload),
      });

      const data = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI 返回异常");
      }

      const { data: assistantMessageData, error: assistantInsertError } =
        await supabase
          .from("messages")
          .insert({
            conversation_id: activeConversationId,
            role: "assistant",
            content: data.reply,
            sort_order: userSortOrder + 1,
            metadata: { model },
          })
          .select("id, role, content, sort_order")
          .single();

      if (assistantInsertError) {
        throw assistantInsertError;
      }

      const assistantMessage = toMessage(
        assistantMessageData as {
          id: string;
          role: "user" | "assistant" | "system";
          content: string;
          sort_order: number;
        },
      );
      if (!assistantMessage) {
        throw new Error("AI 消息写入失败");
      }
      setMessages((prev) => [...prev, assistantMessage]);

      const { data: touchedAfterReply } = await supabase
        .from("conversations")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", activeConversationId)
        .select("id, title, updated_at, meta")
        .single();

      if (touchedAfterReply) {
        upsertConversation(
          toConversation(
            touchedAfterReply as {
              id: string;
              title: string | null;
              updated_at: string;
              meta: Record<string, unknown> | null;
            },
          ),
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "请求失败，请稍后重试";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const createNewConversation = async () => {
    if (!userId) return;
    setError("");
    try {
      await createConversation(userId, model, {
        resumeId: selectedResumeId,
        jobDescriptionId: selectedJobDescriptionId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建会话失败");
    }
  };

  const deleteConversation = async (conversationId: string) => {
    setError("");
    try {
      const { error: deleteError } = await supabase
        .from("conversations")
        .delete()
        .eq("id", conversationId);

      if (deleteError) {
        throw deleteError;
      }

      const remaining = conversations.filter((item) => item.id !== conversationId);
      setConversations(remaining);

      if (activeConversationId !== conversationId) return;

      if (remaining.length > 0) {
        await switchConversation(remaining[0]);
        return;
      }

      if (userId) {
        await createConversation(userId, model);
      } else {
        setActiveConversationId("");
        setMessages([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除会话失败");
    }
  };

  const clearCurrentMessages = async () => {
    if (!activeConversationId) return;
    setError("");
    try {
      const { error: deleteError } = await supabase
        .from("messages")
        .delete()
        .eq("conversation_id", activeConversationId);
      if (deleteError) throw deleteError;

      setMessages([]);
      const { data } = await supabase
        .from("conversations")
        .update({
          title: NEW_CHAT_TITLE,
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeConversationId)
        .select("id, title, updated_at, meta")
        .single();
      if (data) {
        upsertConversation(
          toConversation(
            data as {
              id: string;
              title: string | null;
              updated_at: string;
              meta: Record<string, unknown> | null;
            },
          ),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "清空当前会话失败");
    }
  };

  const analyzeConversation = async () => {
    if (!activeConversationId || messages.length < 2) return;
    setError("");
    setIsAnalyzing(true);
    try {
      const analyzePayload: Record<string, unknown> = { messages, model };
      if (selectedResumeId.trim()) {
        analyzePayload.resumeId = selectedResumeId.trim();
      }
      if (selectedJobDescriptionId.trim()) {
        analyzePayload.jobDescriptionId = selectedJobDescriptionId.trim();
      }

      const res = await fetch("/api/chat/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(analyzePayload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "生成报告失败");

      const newMeta = { ...(activeConversation?.meta || {}), report: data };

      const { data: updatedConv, error: updateError } = await supabase
        .from("conversations")
        .update({
          meta: newMeta,
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeConversationId)
        .select("id, title, updated_at, meta")
        .single();

      if (updateError) throw updateError;
      if (updatedConv) {
        upsertConversation(
          toConversation(
            updatedConv as {
              id: string;
              title: string | null;
              updated_at: string;
              meta: Record<string, unknown> | null;
            },
          ),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "分析请求异常");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const onModelChange = async (nextModel: AIModel) => {
    setModel(nextModel);
    if (!activeConversationId) return;
    const now = new Date().toISOString();
    const { data, error: updateError } = await supabase
      .from("conversations")
      .update({
        meta: { ...(activeConversation?.meta ?? {}), preferredModel: nextModel },
        updated_at: now,
      })
      .eq("id", activeConversationId)
      .select("id, title, updated_at, meta")
      .single();

    if (updateError) {
      setError(updateError.message);
      return;
    }

    if (data) {
      upsertConversation(
        toConversation(
          data as {
            id: string;
            title: string | null;
            updated_at: string;
            meta: Record<string, unknown> | null;
          },
        ),
      );
    }
  };

  const persistChatContextMeta = useCallback(
    async (nextResumeId: string, nextJobDescriptionId: string) => {
      if (!activeConversationId) return;
      const now = new Date().toISOString();
      const { data, error: updateError } = await supabase
        .from("conversations")
        .update({
          meta: {
            ...(activeConversation?.meta ?? {}),
            chatResumeId: nextResumeId.trim() || null,
            chatJobDescriptionId: nextJobDescriptionId.trim() || null,
          },
          updated_at: now,
        })
        .eq("id", activeConversationId)
        .select("id, title, updated_at, meta")
        .single();

      if (updateError) {
        setError(updateError.message);
        return;
      }

      if (data) {
        upsertConversation(
          toConversation(
            data as {
              id: string;
              title: string | null;
              updated_at: string;
              meta: Record<string, unknown> | null;
            },
          ),
        );
      }
    },
    [activeConversation?.meta, activeConversationId, supabase, upsertConversation],
  );

  const startRenameConversation = (conversation: Conversation) => {
    setEditingConversationId(conversation.id);
    setEditingTitle(conversation.title || "");
    setError("");
  };

  const cancelRenameConversation = () => {
    setEditingConversationId("");
    setEditingTitle("");
    setSavingRename(false);
  };

  const saveRenameConversation = async (conversationId: string) => {
    const nextTitle = editingTitle.trim();
    if (!nextTitle) {
      setError("对话标题不能为空");
      return;
    }
    setSavingRename(true);
    setError("");
    try {
      const target = conversations.find((item) => item.id === conversationId);
      const { data, error: renameError } = await supabase
        .from("conversations")
        .update({
          title: nextTitle,
          meta: { ...(target?.meta ?? {}), manuallyRenamed: true },
          updated_at: new Date().toISOString(),
        })
        .eq("id", conversationId)
        .select("id, title, updated_at, meta")
        .single();

      if (renameError) {
        throw renameError;
      }

      if (data) {
        upsertConversation(
          toConversation(
            data as {
              id: string;
              title: string | null;
              updated_at: string;
              meta: Record<string, unknown> | null;
            },
          ),
        );
      }
      cancelRenameConversation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "重命名失败");
    } finally {
      setSavingRename(false);
    }
  };

  useEffect(() => {
    let alive = true;

    const bootstrap = async () => {
      setInitializing(true);
      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          window.location.href = "/login?next=/chat";
          return;
        }

        if (!alive) return;
        setUserId(user.id);

        const { data: vipData } = await supabase.rpc("is_vip");
        if (alive && vipData) {
          setRealVip(true);
        }

        const [
          { data: convData, error: conversationError },
          { data: resumeData, error: resumeError },
          { data: jdData, error: jdError },
        ] = await Promise.all([
          supabase
            .from("conversations")
            .select("id, title, updated_at, meta")
            .order("updated_at", { ascending: false }),
          supabase
            .from("resumes")
            .select("id, title, created_at")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false }),
          supabase
            .from("job_descriptions")
            .select("id, title, updated_at")
            .eq("user_id", user.id)
            .order("updated_at", { ascending: false }),
        ]);

        if (conversationError) throw conversationError;
        if (resumeError) throw resumeError;
        if (jdError) throw jdError;

        const resumesMapped = ((resumeData ?? []) as Array<{ id: string; title: string | null }>).map(
          (row) => ({
            id: row.id,
            title: row.title?.trim() || "未命名简历",
          }),
        );
        const jdMapped = ((jdData ?? []) as Array<{ id: string; title: string | null }>).map((row) => ({
          id: row.id,
          title: row.title?.trim() || "未命名 JD",
        }));

        if (!alive) return;
        setResumeList(resumesMapped);
        setJdList(jdMapped);

        const list = ((convData ?? []) as Array<{
          id: string;
          title: string | null;
          updated_at: string;
          meta: Record<string, unknown> | null;
        }>).map(toConversation);

        if (!alive) return;
        setConversations(list);

        if (list.length === 0) {
          await createConversation(user.id, DEFAULT_AI_MODEL);
          return;
        }

        const first = list[0];
        setActiveConversationId(first.id);
        setModel(getModelFromMeta(first.meta));
        setSelectedResumeId(metaUuidString(first.meta, "chatResumeId"));
        setSelectedJobDescriptionId(metaUuidString(first.meta, "chatJobDescriptionId"));
        await loadMessages(first.id);
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "加载会话失败");
      } finally {
        if (alive) {
          setInitializing(false);
        }
      }
    };

    void bootstrap();

    return () => {
      alive = false;
    };
  }, [createConversation, loadMessages, supabase]);

  useEffect(() => {
    const panel = messageListRef.current;
    if (!panel) return;
    panel.scrollTop = panel.scrollHeight;
  }, [messages, loadingMessages, activeConversationId]);

  const activeMessageTitle = activeConversation?.title || NEW_CHAT_TITLE;
  const report = (activeConversation?.meta?.report as ConversationReport | undefined) ?? null;
  const reportScore =
    typeof report?.score === "number" || typeof report?.score === "string"
      ? report.score
      : "-";
  const reportImprovements =
    typeof report?.improvements === "string" ? report.improvements : "";

  const handleSignOut = async () => {
    setMessages([]);
    setConversations([]);
    setError("");
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } catch {
      // 忽略客户端未配置等错误
    } finally {
      setSigningOut(false);
      window.location.href = "/";
    }
  };

  return (
    <main className="page-shell">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h1 className="section-title" style={{ margin: 0 }}>AI 面试官</h1>
          {hasVipAccess ? (
            <span className="badge badge-gold">👑 VIP 会员</span>
          ) : (
            <span className="badge">普通用户</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="btn btn-secondary"
            style={{ padding: "8px 12px" }}
          >
            {signingOut ? "退出中…" : "退出登录"}
          </button>
        </div>
      </div>
      <p className="section-desc" style={{ marginBottom: 16 }}>
        像真实面试一样一问一答。先选好你要冲的岗位和对应简历，再开始对话；觉得差不多了就点「结束面试，生成短评」，听听一位大厂面试官给你的真实反馈。
      </p>

      <section className="split-layout">
        <aside className="surface-card" style={{ padding: 10, minHeight: 520, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong>对话管理</strong>
            <button type="button" onClick={createNewConversation} className="btn btn-secondary" style={{ padding: "6px 10px" }}>
              新建
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto" }}>
            {initializing ? (
              <p style={{ opacity: 0.65, fontSize: 14 }}>加载中…</p>
            ) : conversations.length === 0 ? (
              <p style={{ opacity: 0.65, fontSize: 14 }}>暂无会话，点击右上角新建。</p>
            ) : (
              conversations.map((conversation) => {
                const isActive = conversation.id === activeConversationId;
                const isEditing = editingConversationId === conversation.id;
                return (
                  <div
                    key={conversation.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      void switchConversation(conversation);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        void switchConversation(conversation);
                      }
                    }}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 2,
                      padding: 8,
                      cursor: "pointer",
                      background: isActive ? "var(--primary-soft)" : "var(--bg-elevated)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      {isEditing ? (
                        <input
                          value={editingTitle}
                          onChange={(event) => setEditingTitle(event.target.value)}
                          onClick={(event) => event.stopPropagation()}
                          className="form-control"
                          style={{ flex: 1, padding: "6px 8px" }}
                        />
                      ) : (
                        <span style={{ fontWeight: isActive ? 600 : 500, lineHeight: 1.4 }}>
                          {conversation.title || NEW_CHAT_TITLE}
                        </span>
                      )}
                      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void saveRenameConversation(conversation.id);
                              }}
                              disabled={savingRename}
                              className="btn btn-ghost"
                              style={{ padding: "4px 6px" }}
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                cancelRenameConversation();
                              }}
                              disabled={savingRename}
                              className="btn btn-ghost"
                              style={{ padding: "4px 6px" }}
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              startRenameConversation(conversation);
                            }}
                            className="btn btn-ghost"
                            style={{ padding: "4px 6px" }}
                          >
                            重命名
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void deleteConversation(conversation.id);
                          }}
                          className="btn btn-ghost"
                          style={{ padding: "4px 6px" }}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                    <span style={{ fontSize: 12, opacity: 0.7 }}>
                      {new Date(conversation.updatedAt).toLocaleString()}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <div className="surface-card" style={{ padding: 12, minHeight: 520, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <strong>{activeMessageTitle}</strong>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label htmlFor="ai-model" style={{ fontSize: 14, opacity: 0.8 }}>
                AI 模型
              </label>
              <select
                id="ai-model"
                value={model}
                onChange={(event) => {
                  void onModelChange(event.target.value as AIModel);
                }}
                className="form-control"
                style={{ width: 180, padding: "8px 10px" }}
              >
                {AI_MODELS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <button type="button" onClick={analyzeConversation} disabled={isAnalyzing || messages.length < 2} className="btn" style={{ padding: "8px 10px", background: "#e6f4ee", borderColor: "#9bcdb6", color: "var(--success)", fontWeight: 600 }}>
                {isAnalyzing ? "正在评估..." : "结束面试，生成短评"}
              </button>
              <button type="button" onClick={clearCurrentMessages} className="btn btn-secondary" style={{ padding: "8px 10px" }}>
                清空当前对话
              </button>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              alignItems: "center",
              fontSize: 13,
              paddingTop: 4,
              borderTop: "1px solid var(--border)",
            }}
          >
            <span style={{ opacity: 0.75, whiteSpace: "nowrap" }}>本会话上下文</span>
            <label htmlFor="chat-resume" style={{ opacity: 0.8 }}>
              简历
            </label>
            <select
              id="chat-resume"
              value={selectedResumeId}
              disabled={initializing || !activeConversationId}
              onChange={(event) => {
                const value = event.target.value;
                setSelectedResumeId(value);
                void persistChatContextMeta(value, selectedJobDescriptionId);
              }}
              className="form-control"
              style={{ minWidth: 200, maxWidth: 280, padding: "6px 8px" }}
            >
              <option value="">默认（个人设置 / 最新简历）</option>
              {resumeSelectOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <label htmlFor="chat-jd" style={{ opacity: 0.8 }}>
              岗位 JD
            </label>
            <select
              id="chat-jd"
              value={selectedJobDescriptionId}
              disabled={initializing || !activeConversationId}
              onChange={(event) => {
                const value = event.target.value;
                setSelectedJobDescriptionId(value);
                void persistChatContextMeta(selectedResumeId, value);
              }}
              className="form-control"
              style={{ minWidth: 200, maxWidth: 280, padding: "6px 8px" }}
            >
              <option value="">不附带 JD</option>
              {jdSelectOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <Link href="/resume" className="btn btn-secondary" style={{ padding: "6px 10px", fontSize: 13 }}>
              管理简历
            </Link>
            <Link href="/jd" className="btn btn-secondary" style={{ padding: "6px 10px", fontSize: 13 }}>
              管理 JD
            </Link>
          </div>

          <section
            ref={messageListRef}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              flex: 1,
              minHeight: 360,
              maxHeight: 520,
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              overflowY: "auto",
              background: "var(--bg-muted)",
            }}
          >
            {report ? (
              <div style={{ background: "#fff7e0", border: "1px solid #e0b94a", padding: "12px 16px", borderRadius: 4, marginBottom: 12 }}>
                <h3 style={{ color: "#8a6300", fontSize: 16, marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
                   <span>最终评估得分：</span>
                   <strong style={{ fontSize: 24 }}>{reportScore}</strong> 分
                </h3>
                <p style={{ color: "#5b4400", fontSize: 14, lineHeight: 1.6 }}>{reportImprovements}</p>
              </div>
            ) : null}
            {loadingMessages ? (
              <p style={{ opacity: 0.65 }}>正在加载会话消息…</p>
            ) : messages.length === 0 ? (
              <p style={{ opacity: 0.65 }}>还没有消息，先输入一句话开始聊天。</p>
            ) : (
              messages.map((message) => (
                <div
                  key={message.id}
                  style={{
                    alignSelf: message.role === "user" ? "flex-end" : "flex-start",
                    maxWidth: "85%",
                    padding: "10px 12px",
                    borderRadius: 4,
                    background: message.role === "user" ? "var(--primary)" : "var(--bg-elevated)",
                    color: message.role === "user" ? "#ffffff" : "var(--text-primary)",
                    border: message.role === "user" ? "1px solid var(--primary)" : "1px solid var(--border)",
                    whiteSpace: "pre-wrap",
                    lineHeight: 1.6,
                  }}
                >
                  {message.content}
                </div>
              ))
            )}
          </section>

          <form onSubmit={onSubmit} style={{ display: "flex", gap: 8 }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入你的简历问题，例如：请帮我优化自我介绍"
              className="form-control"
              style={{ flex: 1 }}
            />
            <button type="submit" disabled={!canSend} className="btn btn-primary" style={{ padding: "10px 16px" }}>
              {loading ? "发送中..." : "发送"}
            </button>
          </form>
        </div>
      </section>

      {error ? <p className="status-error" style={{ marginTop: 10 }}>{error}</p> : null}
    </main>
  );
}
