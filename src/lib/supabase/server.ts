import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { assertSupabaseServerEnv } from "./env";

/**
 * 服务端组件 / Route Handler 中使用的 Supabase 客户端。
 */
export async function createServerSupabaseClient() {
  const { url, anonKey } = assertSupabaseServerEnv();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server Component 中可能无法 set cookie，由 Middleware 刷新会话处理
        }
      },
    },
  });
}
