import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "RResume — AI 简历评审",
  description: "上传简历、匹配岗位、AI 出题与润色，参与排行榜与分享。",
};

export default function HomePage() {
  const features = [
    {
      title: "岗位匹配",
      desc: "对比简历与 JD，快速了解匹配点与缺口。",
    },
    {
      title: "对话评阅",
      desc: "与 AI 对话，获得润色建议与发展方向。",
    },
    {
      title: "排行榜",
      desc: "多维度打分，参与排行（可选）。",
    },
    {
      title: "多简历与标签",
      desc: "前端 / 后端等标签管理多份简历。",
    },
    {
      title: "洞察",
      desc: "查看脱敏后的高分简历样例。",
    },
  ];

  return (
    <main className="hero-shell">
      <header style={{ marginBottom: 42 }}>
        <p className="badge badge-primary" style={{ marginBottom: 14 }}>
          RResume
        </p>
        <h1 className="section-title" style={{ lineHeight: 1.2, marginBottom: 14 }}>
          用 AI 评审简历，看清匹配度与提升空间
        </h1>
        <p className="section-desc" style={{ fontSize: 18, maxWidth: 640 }}>
          登录后可使用对话助手；后续将支持简历上传、与 JD 匹配、出题巩固、润色与排行榜等功能。
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 28 }}>
          <Link href="/login" className="btn btn-primary" style={{ padding: "12px 22px", fontWeight: 600 }}>
            登录 / 注册
          </Link>
          <Link href="/chat" className="btn btn-secondary" style={{ padding: "12px 22px", fontWeight: 600 }}>
            进入对话（需登录）
          </Link>
          <Link href="/resume" className="btn btn-secondary" style={{ padding: "12px 22px", fontWeight: 600 }}>
            简历管理（需登录）
          </Link>
          <Link href="/jd" className="btn btn-secondary" style={{ padding: "12px 22px", fontWeight: 600 }}>
            岗位 JD（需登录）
          </Link>
        </div>
      </header>

      <section style={{ display: "grid", gap: 16 }}>
        <h2 style={{ fontSize: 20, marginBottom: 4 }}>核心能力</h2>
        <ul
          style={{
            listStyle: "none",
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
          }}
        >
          {features.map((item) => (
            <li
              key={item.title}
              className="surface-card"
              style={{ padding: 20 }}
            >
              <strong style={{ display: "block", marginBottom: 8 }}>{item.title}</strong>
              <span className="muted" style={{ lineHeight: 1.55, fontSize: 15 }}>
                {item.desc}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <footer
        style={{
          marginTop: 56,
          paddingTop: 24,
          borderTop: "1px solid var(--border)",
          fontSize: 14,
        }}
      >
        <p>使用邮箱登录即可开始。数据存储于 Supabase，暗色主题适配系统偏好。</p>
      </footer>
    </main>
  );
}
