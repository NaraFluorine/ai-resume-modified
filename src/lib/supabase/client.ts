import { createBrowserClient } from "@supabase/ssr";

/**
 * 浏览器端 Supabase 客户端（仅打包 NEXT_PUBLIC_*）。
 */
export function createBrowserSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    if (typeof window === "undefined") {
      // Next.js 预渲染阶段允许使用占位值，避免因环境变量缺失导致构建失败。
      return createBrowserClient(
        "http://127.0.0.1:54321",
        "missing-next-public-supabase-anon-key"
      );
    }
    throw new Error(
      "请在 .env 中配置 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_ANON_KEY。"
    );
  }
  return createBrowserClient(url, anonKey);
}
