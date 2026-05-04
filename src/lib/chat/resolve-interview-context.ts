import type { SupabaseClient } from "@supabase/supabase-js";

type Db = SupabaseClient;

/**
 * 解析面试对话用的简历正文：优先 resumeId（服务端校验归属），其次内联 resumeText，否则默认简历 / 最新一条。
 */
export async function resolveResumeText(
  supabase: Db,
  userId: string,
  input: { resumeId?: string | null; resumeText?: string | null },
): Promise<{ resumeText?: string; error?: string; status?: number }> {
  const idRaw = input.resumeId;
  if (typeof idRaw === "string" && idRaw.trim().length > 0) {
    const id = idRaw.trim();
    const { data, error } = await supabase
      .from("resumes")
      .select("extracted_text")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (error || !data) {
      return { error: "简历不存在或无权访问", status: 404 };
    }
    const text = typeof data.extracted_text === "string" ? data.extracted_text.trim() : "";
    if (!text) {
      return {
        error: "该简历暂无解析文本，请稍后再试或更换简历",
        status: 400,
      };
    }
    return { resumeText: text };
  }

  const trimmedInline =
    typeof input.resumeText === "string" ? input.resumeText.trim() : "";
  if (trimmedInline.length > 0) {
    return { resumeText: trimmedInline };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("default_resume_id")
    .eq("id", userId)
    .single();

  let targetId = profile?.default_resume_id as string | null | undefined;
  if (!targetId) {
    const { data: latest } = await supabase
      .from("resumes")
      .select("id")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest?.id) targetId = latest.id as string;
  }

  if (!targetId) {
    return {};
  }

  const { data: resume } = await supabase
    .from("resumes")
    .select("extracted_text")
    .eq("id", targetId)
    .single();

  const fallback = typeof resume?.extracted_text === "string" ? resume.extracted_text.trim() : "";
  return fallback ? { resumeText: fallback } : {};
}

/**
 * 按 JD id 拉取正文（extracted_text 优先，否则 content），并校验归属。
 */
export async function resolveJdText(
  supabase: Db,
  userId: string,
  jobDescriptionId?: string | null,
): Promise<{ jdText?: string; error?: string; status?: number }> {
  if (typeof jobDescriptionId !== "string" || jobDescriptionId.trim().length === 0) {
    return {};
  }

  const id = jobDescriptionId.trim();
  const { data, error } = await supabase
    .from("job_descriptions")
    .select("content, extracted_text")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (error || !data) {
    return { error: "岗位 JD 不存在或无权访问", status: 404 };
  }

  const extracted =
    typeof data.extracted_text === "string" ? data.extracted_text.trim() : "";
  const content = typeof data.content === "string" ? data.content.trim() : "";
  const jdText = extracted.length > 0 ? extracted : content;
  if (!jdText) {
    return { error: "该 JD 暂无可用正文", status: 400 };
  }
  return { jdText };
}
