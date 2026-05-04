/**
 *服务端 / 中间件可用：支持 NEXT_PUBLIC_* 或旧命名 SUPABASE_URL / SUPABASE_PUBLIC_KEY。
 * 浏览器端仅会打包 NEXT_PUBLIC_*，请在 .env 中配置这两项以供客户端使用。
 */
export function getSupabaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    process.env.SUPABASE_URL ??
    ""
  );
}

export function getSupabaseAnonKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.SUPABASE_PUBLIC_KEY ??
    ""
  );
}

export function assertSupabaseServerEnv(): { url: string; anonKey: string } {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) {
    throw new Error(
      "缺少 Supabase 环境变量：请设置 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_ANON_KEY（服务端可额外用 SUPABASE_URL / SUPABASE_PUBLIC_KEY）。"
    );
  }
  return { url, anonKey };
}
