"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const DEMO_VIP_STORAGE_KEY = "demo_vip_enabled";
const DEMO_VIP_EVENT_NAME = "demo-vip-changed";

function readDemoVipEnabled() {
  if (typeof window === "undefined") {
    return false;
  }
  return window.localStorage.getItem(DEMO_VIP_STORAGE_KEY) === "1";
}

function writeDemoVipEnabled(enabled: boolean) {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(DEMO_VIP_STORAGE_KEY, enabled ? "1" : "0");
  // 延迟到当前调用栈之后再广播，避免在同一渲染阶段连锁 setState。
  queueMicrotask(() => {
    window.dispatchEvent(new CustomEvent<boolean>(DEMO_VIP_EVENT_NAME, { detail: enabled }));
  });
}

export function useDemoVip() {
  // 必须与 SSR 首帧一致（服务端无 localStorage），否则会 hydration mismatch
  const [demoVipEnabled, setDemoVipEnabledState] = useState(false);
  const demoVipEnabledRef = useRef(false);

  useEffect(() => {
    const fromStorage = readDemoVipEnabled();
    demoVipEnabledRef.current = fromStorage;
    setDemoVipEnabledState(fromStorage);
  }, []);

  useEffect(() => {
    demoVipEnabledRef.current = demoVipEnabled;
  }, [demoVipEnabled]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === DEMO_VIP_STORAGE_KEY) {
        setDemoVipEnabledState(event.newValue === "1");
      }
    };

    const onDemoVipChanged = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      setDemoVipEnabledState(!!customEvent.detail);
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(DEMO_VIP_EVENT_NAME, onDemoVipChanged);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(DEMO_VIP_EVENT_NAME, onDemoVipChanged);
    };
  }, []);

  const setDemoVipEnabled = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const prev = demoVipEnabledRef.current;
      const resolved = typeof next === "function" ? next(prev) : next;
      if (resolved === prev) return;
      demoVipEnabledRef.current = resolved;
      setDemoVipEnabledState(resolved);
      writeDemoVipEnabled(resolved);
    },
    [],
  );

  return { demoVipEnabled, setDemoVipEnabled };
}
