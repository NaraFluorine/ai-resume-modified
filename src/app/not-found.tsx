import Link from "next/link";

export default function NotFound() {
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
      <h1 style={{ fontSize: 72, fontWeight: 700, opacity: 0.35, marginBottom: 8 }}>404</h1>
      <h2 style={{ fontSize: 22, marginBottom: 12 }}>页面不存在</h2>
      <p className="section-desc" style={{ maxWidth: 420, marginBottom: 28 }}>
        链接可能有误或页面已移动。你可以返回首页或登录后继续使用。
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
        <Link href="/" className="btn btn-primary" style={{ padding: "12px 20px", fontWeight: 600 }}>
          返回首页
        </Link>
        <Link href="/login" className="btn btn-secondary" style={{ padding: "12px 20px", fontWeight: 600 }}>
          去登录
        </Link>
      </div>
      </section>
    </main>
  );
}
