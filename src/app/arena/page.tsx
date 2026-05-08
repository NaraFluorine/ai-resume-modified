"use client";

import { useCallback, useEffect, useState } from "react";
import { useDemoVip } from "@/lib/demo-vip";

type ArenaItem = {
  rank: number;
  id: string;
  totalScore: number;
  dimensions: Record<string, string | number>;
  time: string;
  isVipLocked: boolean;
  redactedResume: string | null;
};

export default function ArenaPage() {
  const [list, setList] = useState<ArenaItem[]>([]);
  const [isVip, setIsVip] = useState(false);
  const { demoVipEnabled } = useDemoVip();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [expandedId, setExpandedId] = useState("");

  const fetchLeaderboard = useCallback(async (demoVip: boolean) => {
    const res = await fetch(`/api/arena/leaderboard?demoVip=${demoVip ? "1" : "0"}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error);
    }
    return data;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchLeaderboard(demoVipEnabled);
        if (cancelled) return;
        setList(data.list || []);
        setIsVip(data.isVip);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "获取榜单失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [demoVipEnabled, fetchLeaderboard]);

  const onEnterArena = async () => {
    if (!confirm("将使用你当前的默认简历参加排行，约需 15 秒。是否继续？")) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/arena/submit", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      alert(`提交成功，你的综合得分是 ${data.score}。AI 点评：${data.comment}`);
      const latest = await fetchLeaderboard(demoVipEnabled); // refresh list
      setList(latest.list || []);
      setIsVip(latest.isVip);
    } catch (err) {
      setError(err instanceof Error ? err.message : "参赛失败");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleExpand = (item: ArenaItem) => {
    if (expandedId === item.id) {
      setExpandedId("");
      return;
    }
    
    if (item.isVipLocked) {
      alert("这份高分脱敏简历目前只对 VIP 会员开放查看，升级后即可解锁。");
      return;
    }

    setExpandedId(item.id);
  };

  return (
    <main className="page-shell" style={{ maxWidth: 1000 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 className="section-title" style={{ margin: 0 }}>简历排行榜</h1>
      </div>

      <div className="surface-card" style={{ padding: 20, marginBottom: 20 }}>
        <h2 style={{ fontSize: 20, marginBottom: 8 }}>看看你的简历能排第几</h2>
        <p className="section-desc" style={{ marginTop: 10, marginBottom: 16 }}>
          AI 会从技术深度、业务量化、逻辑表达等多个维度对你的简历打分，并和其他人一起排序。排行靠前的简历会被自动脱敏后供大家参考学习，你的姓名、电话、邮箱等隐私信息都不会公开。
        </p>
        <button
          type="button"
          onClick={onEnterArena}
          disabled={submitting}
          className="btn btn-primary"
          style={{ padding: "10px 24px", fontSize: 16 }}>
          {submitting ? "正在评估，约需 15 秒…" : "参加排行"}
        </button>
        {error && <p className="status-error" style={{ marginTop: 12 }}>{error}</p>}
      </div>

      <h2 style={{ marginBottom: 2, fontSize: 20 }}>
        简历得分排行榜 {isVip && <span className="badge badge-gold" style={{ marginLeft: 8 }}>已解锁脱敏查阅权限</span>}
      </h2>
      {loading ? (
        <p style={{ opacity: 0.6 }}>正在加载榜单…</p>
      ) : list.length === 0 ? (
        <p style={{ opacity: 0.6 }}>暂时还没有人参与排行，欢迎你来当第一个。</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          {list.map(item => (
            <div key={item.id} className="soft-card" style={{ background: expandedId === item.id ? "var(--primary-soft)" : "var(--bg-elevated)", overflow: "hidden" }}>
              <div style={{ padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, cursor: "pointer" }} onClick={() => toggleExpand(item)}>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ fontSize: 24, fontWeight: "bold", width: 40, textAlign: "center", color: item.rank <= 3 ? "#b45309" : "var(--text-primary)" }}>
                    #{item.rank}
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 600 }}>匿名候选人（{item.totalScore} 分）</div>
                    <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>
                      技术 {item.dimensions?.technical_depth || 0}　·　产出 {item.dimensions?.impact || 0}　·　表达 {item.dimensions?.clarity || 0}　·　点评：{item.dimensions?.comment || "—"}
                    </div>
                  </div>
                </div>
                <div>
                  {item.isVipLocked ? <span className="badge badge-gold">VIP 可查看</span> : <span className="faint">{expandedId === item.id ? "收起" : "查看简历"}</span>}
                </div>
              </div>

              {expandedId === item.id && !item.isVipLocked && (
                <div style={{ borderTop: "1px solid var(--border)", padding: 20, whiteSpace: "pre-wrap", background: "var(--bg-muted)", lineHeight: 1.6, fontSize: 14 }}>
                  {item.redactedResume}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
