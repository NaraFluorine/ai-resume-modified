import type { SupabaseClient } from "@supabase/supabase-js";

export type ConversationGate =
  | { ok: true }
  | { ok: false; status: number; error: string };

export async function assertConversationOwnedByUser(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
): Promise<ConversationGate> {
  const { data, error } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    return { ok: false, status: 500, error: "会话校验失败" };
  }
  if (!data) {
    return { ok: false, status: 403, error: "无权访问该会话" };
  }
  return { ok: true };
}

/** 按 sort_order 从新到旧取 user 消息 created_at，最多 2 条（当前轮 + 上一轮） */
export async function fetchRecentUserMessageTimes(
  supabase: SupabaseClient,
  conversationId: string,
): Promise<{ currentUserMessageAt: string | null; previousUserMessageAt: string | null }> {
  const { data, error } = await supabase
    .from("messages")
    .select("created_at")
    .eq("conversation_id", conversationId)
    .eq("role", "user")
    .order("sort_order", { ascending: false })
    .limit(2);

  if (error || !data?.length) {
    return { currentUserMessageAt: null, previousUserMessageAt: null };
  }

  const currentUserMessageAt = data[0]?.created_at ?? null;
  const previousUserMessageAt = data.length >= 2 ? (data[1]?.created_at ?? null) : null;

  return { currentUserMessageAt, previousUserMessageAt };
}

export function buildRequestTimingPromptBlock(params: {
  requestTimeIso: string;
  previousUserMessageAt: string | null;
}): string {
  const prev =
    params.previousUserMessageAt ??
    "无（本会话首次用户消息；不存在上一条用户消息时间）";

  return `【请求时间元数据（服务端，用于判断用户两次发言间隔；请勿编造间隔）】
- 本次请求处理时间（服务器 UTC）：${params.requestTimeIso}
- 上次用户消息时间（同一会话中上一条 user 消息的入库时间，UTC）：${prev}
以上时间来自数据库或服务器时钟，可与候选人回答中涉及的时间表述交叉校验。`;
}
