import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "./env";

function getServiceRoleKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    // 兼容错误地写在 NEXT_PUBLIC_* 下的旧配置（应避免暴露到浏览器打包）
    process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY ??
    ""
  );
}

/**
 * 仅服务端使用：绕过 RLS。调用前必须用用户会话校验资源归属。
 */
export function createServiceRoleSupabaseClient() {
  const url = getSupabaseUrl();
  const serviceRoleKey = getServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw new Error(
      "缺少 SUPABASE_SERVICE_ROLE_KEY：在 Supabase Dashboard → Project Settings → API 复制 service_role 密钥，写入服务端环境变量（勿使用 NEXT_PUBLIC_ 前缀）。",
    );
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
