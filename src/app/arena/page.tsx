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
    if (!confirm("这将会分析您的默认简历，并消耗系统大语言模型打榜服务，耗时可能较长。确认跨入竞技场？")) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/arena/submit", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      alert(`挑战成功！您的综合得分为 ${data.score}。AI 点评: ${data.comment}`);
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
      alert("⚠️ 此份满分绝密脱敏简历仅供👑 VIP 会员进行剖析研读。请升级获取详细攻略体系！");
      return;
    }

    setExpandedId(item.id);
  };

  return (
    <main className="page-shell" style={{ maxWidth: 1000 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 className="section-title" style={{ margin: 0 }}>⚔️ 简历竞技场</h1>
      </div>

      <div className="surface-card" style={{ padding: 20, marginBottom: 20 }}>
        <h2>打响你的职业声望</h2>
        <p className="section-desc" style={{ marginTop: 10, marginBottom: 16 }}>
          AI 会从 技术深度、业务量化、逻辑架构 等多维度苛刻评价您的履历，最终计分排行。
          排行靠前者不仅证明实力，平台还会全自动对您的关键隐私 PII 进行擦除后供大家瞻仰。
        </p>
        <button 
          type="button" 
          onClick={onEnterArena} 
          disabled={submitting}
          className="btn btn-primary"
          style={{ padding: "10px 24px", fontSize: 16 }}>
          {submitting ? "系统测算中 (~15秒)..." : "⚡ 投递我的简历至深渊"}
        </button>
        {error && <p className="status-error" style={{ marginTop: 12 }}>{error}</p>}
      </div>

      <h2 style={{ marginBottom: 2 }}>
        🏆 巅峰战力榜 {isVip && <span className="badge badge-gold" style={{ marginLeft: 8 }}>已解锁脱敏查阅权限</span>}
      </h2>
      {loading ? (
        <p style={{ opacity: 0.6 }}>扫荡榜单中...</p>
      ) : list.length === 0 ? (
        <p style={{ opacity: 0.6 }}>当前无竞技者</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          {list.map(item => (
            <div key={item.id} className="soft-card" style={{ background: expandedId === item.id ? "rgba(79,124,255,0.08)" : "rgba(255,255,255,0.01)", overflow: "hidden" }}>
              <div style={{ padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, cursor: "pointer" }} onClick={() => toggleExpand(item)}>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ fontSize: 24, fontWeight: "bold", width: 40, textAlign: "center", color: item.rank <= 3 ? "#fbbf24" : "var(--text-primary)" }}>
                    #{item.rank}
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: "bold" }}>匿名大佬 ({item.totalScore}分)</div>
                    <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>
                      技术: {item.dimensions?.technical_depth || 0} | 
                      产出: {item.dimensions?.impact || 0} |
                      表达: {item.dimensions?.clarity || 0} |
                      综合点评: {item.dimensions?.comment || "强"}
                    </div>
                  </div>
                </div>
                <div>
                  {item.isVipLocked ? <span className="badge badge-gold">🔒 VIP 解锁查阅</span> : <span className="faint">{expandedId === item.id ? "收起" : "深入解析"}</span>}
                </div>
              </div>

              {expandedId === item.id && !item.isVipLocked && (
                <div style={{ borderTop: "1px solid var(--border)", padding: 20, whiteSpace: "pre-wrap", background: "rgba(8,12,25,0.5)", lineHeight: 1.6, fontSize: 14 }}>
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
