"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useDemoVip } from "@/lib/demo-vip";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/", label: "首页" },
  { href: "/chat", label: "聊天" },
  { href: "/resume", label: "简历" },
  { href: "/jd", label: "JD" },
  { href: "/arena", label: "竞技场" },
];

export default function TopNav() {
  const pathname = usePathname();
  const { demoVipEnabled, setDemoVipEnabled } = useDemoVip();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createBrowserSupabaseClient();

    const syncLoginState = async () => {
      const { data, error } = await supabase.auth.getUser();
      if (!active) return;
      const loggedIn = !error && !!data.user;
      setIsLoggedIn(loggedIn);
      if (!loggedIn) {
        setDemoVipEnabled(false);
      }
    };

    void syncLoginState();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void syncLoginState();
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [setDemoVipEnabled]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
    } catch {
      // 忽略客户端未配置等错误
    } finally {
      setSigningOut(false);
      window.location.href = "/";
    }
  };

  return (
    <header className="top-nav-wrap">
      <div className="top-nav-inner">
        <Link href="/" className="top-brand">
          RResume
        </Link>
        <nav className="top-nav-links">
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`top-nav-link ${isActive ? "top-nav-link-active" : ""}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="top-nav-actions">
          <span className="faint" style={{ fontSize: 13 }}>
            当前模式：{demoVipEnabled ? "VIP 用户" : "普通用户"}
          </span>
          <button
            type="button"
            onClick={() => {
              if (!isLoggedIn) return;
              setDemoVipEnabled((prev) => !prev);
            }}
            disabled={!isLoggedIn}
            className={`btn ${demoVipEnabled ? "btn-secondary" : "btn-primary"}`}
            style={{ padding: "7px 12px" }}
            title={isLoggedIn ? "切换演示身份" : "请先登录后再切换"}
          >
            {isLoggedIn
              ? demoVipEnabled
                ? "切换为普通用户"
                : "切换为 VIP 用户"
              : "登录后可切换 VIP"}
          </button>
          {isLoggedIn ? (
            <>
              <span className="faint" style={{ fontSize: 13 }}>
                已登录
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="btn btn-secondary"
                style={{ padding: "7px 12px" }}
              >
                {signingOut ? "退出中…" : "退出登录"}
              </button>
            </>
          ) : (
            <Link href="/login" className="btn btn-secondary" style={{ padding: "7px 12px" }}>
              登录
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
