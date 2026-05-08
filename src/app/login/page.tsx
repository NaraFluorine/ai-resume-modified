"use client";

import { FormEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/chat";
  const authError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(
    authError === "auth_callback" ? "登录链接无效或已过期，请重试。" : ""
  );

  const redirectUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`
      : "";

  const onPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: signError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signError) throw signError;
      router.push(nextPath);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  };

  const onMagicLinkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: redirectUrl,
        },
      });
      if (otpError) throw otpError;
      setMessage("已发送登录邮件，请查收邮箱并点击链接完成登录。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败");
    } finally {
      setLoading(false);
    }
  };

  const onSignUp = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    if (!password) {
      setError("注册请填写密码");
      return;
    }
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: redirectUrl,
        },
      });
      if (signUpError) throw signUpError;
      setMessage("注册成功。若项目开启邮箱验证，请查收邮件；否则可直接使用密码登录。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "注册失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="hero-shell" style={{ maxWidth: 520 }}>
      <section className="surface-card" style={{ padding: 24 }}>
        <h1 style={{ fontSize: 28, marginBottom: 8 }}>登录</h1>
        <p className="section-desc" style={{ marginBottom: 24 }}>
          用邮箱登录，一分钟内就能开始你的下一场面试演练。
        </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <button
          type="button"
          onClick={() => {
            setMode("password");
            setError("");
            setMessage("");
          }}
          style={{
            flex: 1,
            padding: "10px 12px",
            borderRadius: 2,
            border: "1px solid var(--border)",
            cursor: "pointer",
            background: mode === "password" ? "var(--primary-soft)" : "var(--bg-elevated)",
            fontWeight: mode === "password" ? 600 : 400,
            color: "var(--text-primary)",
          }}
        >
          邮箱 + 密码
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("magic");
            setError("");
            setMessage("");
          }}
          style={{
            flex: 1,
            padding: "10px 12px",
            borderRadius: 2,
            border: "1px solid var(--border)",
            cursor: "pointer",
            background: mode === "magic" ? "var(--primary-soft)" : "var(--bg-elevated)",
            fontWeight: mode === "magic" ? 600 : 400,
            color: "var(--text-primary)",
          }}
        >
          魔法链接
        </button>
      </div>

      <form
        onSubmit={mode === "password" ? onPasswordSubmit : onMagicLinkSubmit}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 14, opacity: 0.85 }}>邮箱</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            placeholder="you@example.com"
            className="form-control"
          />
        </label>

        {mode === "password" ? (
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 14, opacity: 0.85 }}>密码</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(ev) => setPassword(ev.target.value)}
              className="form-control"
            />
          </label>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary"
          style={{ marginTop: 8, padding: "12px 16px", fontWeight: 600 }}
        >
          {loading ? "处理中…" : mode === "password" ? "登录" : "发送登录邮件"}
        </button>
      </form>

      {mode === "password" ? (
        <button
          type="button"
          onClick={onSignUp}
          disabled={loading}
          className="btn btn-secondary"
          style={{ marginTop: 12, width: "100%", padding: "12px 16px", fontWeight: 500 }}
        >
          使用当前邮箱与密码注册
        </button>
      ) : null}

      {message ? (
        <p className="status-success" style={{ marginTop: 16, lineHeight: 1.5 }}>
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="status-error" style={{ marginTop: 16, lineHeight: 1.5 }}>
          {error}
        </p>
      ) : null}

      <p style={{ marginTop: 28, fontSize: 14 }} className="faint">
        <Link href="/" style={{ textDecoration: "underline" }}>
          返回首页
        </Link>
      </p>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="hero-shell" style={{ textAlign: "center" }}>加载中…</main>}>
      <LoginForm />
    </Suspense>
  );
}
