import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseResumeToMarkdown } from "@/lib/resume/parser";

type ParseRequestBody = {
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
};

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function getByteLengthFromBase64(base64: string) {
  return Buffer.from(base64, "base64").byteLength;
}

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ error: "未登录或会话失效" }, { status: 401 });
    }

    const body = (await request.json()) as ParseRequestBody;
    const fileName = body.fileName?.trim() || "";
    const mimeType = body.mimeType?.trim() || "application/octet-stream";
    const fileBase64 = body.fileBase64?.trim() || "";

    if (!fileName || !fileBase64) {
      return NextResponse.json(
        { error: "缺少文件名或文件内容，无法解析" },
        { status: 400 },
      );
    }

    const fileBytes = getByteLengthFromBase64(fileBase64);
    if (fileBytes > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "文件过大，请控制在 10MB 以内后重试" },
        { status: 400 },
      );
    }

    const parsed = await parseResumeToMarkdown({ fileName, mimeType, fileBase64 });
    return NextResponse.json({
      markdown: parsed.markdown,
      provider: parsed.provider,
      model: parsed.model,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "简历解析失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

