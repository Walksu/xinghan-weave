import { createContext, createElement, useContext, useEffect, useMemo } from "react";
import type { ReactNode } from "react";

export type Language = "zh-CN" | "en-US";

interface I18nValue {
  lang: Language;
  isEn: boolean;
  t: (zh: string, en: string) => string;
}

const I18nContext = createContext<I18nValue>({
  lang: "zh-CN",
  isEn: false,
  t: (zh) => zh,
});

export function I18nProvider({
  lang,
  children,
}: {
  lang: Language;
  children: ReactNode;
}) {
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === "en-US" ? "Xinghan Agent System" : "星瀚 agent 系统";
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      isEn: lang === "en-US",
      t: (zh: string, en: string) => (lang === "en-US" ? en : zh),
    }),
    [lang],
  );

  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

const DEPT_NAME_EN: Record<string, string> = {
  cross_domain: "Cross-Dept",
  product_writing: "Product & Specs",
  code_general: "Engineering",
  robotics_and_glasses: "Robotics & Glass",
  ai_frontier: "AI Research",
  content_ops: "Content Ops",
  customer_service: "Support & KB",
};

const DEPT_TAG_EN: Record<string, string> = {
  流水线: "Flow",
  轻量: "Lite",
  混合: "Hybrid",
};

export function localizeDeptName(
  deptId: string,
  fallback: string,
  isEn: boolean,
): string {
  return isEn ? DEPT_NAME_EN[deptId] ?? fallback : fallback;
}

export function localizeDeptTag(tag: string, isEn: boolean): string {
  return isEn ? DEPT_TAG_EN[tag] ?? tag : tag;
}
