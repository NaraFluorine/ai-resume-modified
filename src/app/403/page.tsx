import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "无权访问 — RResume",
  description: "你没有权限访问该页面。",
};

export default function ForbiddenPage() {
  return (
    <main className="hero-shell">
      <section
        className="surface-card"
        style={{
          minHeight: "62vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "48px 20px",
          textAlign: "center",
        }}
      >
      <h1 style={{ fontSize: 72, fontWeight: 700, opacity: 0.35, marginBottom: 8 }}>403</h1>
      <h2 style={{ fontSize: 22, marginBottom: 12 }}>无权访问</h2>
      <p className="section-desc" style={{ maxWidth: 420, marginBottom: 28 }}>
        你没有权限查看此内容。若认为有误，请更换账号或联系管理员。
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
        <Link href="/" className="btn btn-primary" style={{ padding: "12px 20px", fontWeight: 600 }}>
          返回首页
        </Link>
        <Link href="/login" className="btn btn-secondary" style={{ padding: "12px 20px", fontWeight: 600 }}>
          切换账号登录
        </Link>
      </div>
      </section>
    </main>
  );
}
