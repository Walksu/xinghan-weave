import { useEffect, useRef, useState } from "react";
import {
  Copy,
  LogIn,
  LogOut,
  Minus,
  PanelLeft,
  RefreshCw,
  Square,
  X,
} from "lucide-react";
import { useI18n } from "../../services/i18n";
import {
  closeWindow,
  isTauriRuntime,
  isWindowMaximized,
  minimizeWindow,
  toggleMaximizeWindow,
} from "../../services/windowControls";
import type { KernelStatus } from "../../services/kernelClient";
import type { Member } from "../../types/weave";
import { MemberAvatar } from "../ui/MemberAvatar";

interface TopBarProps {
  members: Member[];
  currentUser: Member;
  isAuthenticated: boolean;
  authEmail: string | null;
  isRefreshingMembers: boolean;
  openhandsOnline: boolean | null;
  kernelStatus: KernelStatus | null;
  kernelError: string | null;
  sidebarOpen: boolean;
  onOpenLoginModal: () => void;
  onLogout: () => void;
  onRefreshMembers: () => void;
  onToggleMobileSidebar: () => void;
  onCloseMobileSidebar: () => void;
  onOpenOpenHandsModal: () => void;
}

export function TopBar({
  members,
  currentUser,
  isAuthenticated,
  authEmail,
  isRefreshingMembers,
  openhandsOnline,
  kernelStatus,
  kernelError,
  sidebarOpen,
  onOpenLoginModal,
  onLogout,
  onRefreshMembers,
  onToggleMobileSidebar,
  onCloseMobileSidebar,
  onOpenOpenHandsModal,
}: TopBarProps) {
  const [maximized, setMaximized] = useState(true);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inTauri = isTauriRuntime();
  const { t } = useI18n();

  useEffect(() => {
    if (!inTauri) return;
    const syncMaxState = () => {
      isWindowMaximized().then(setMaximized).catch(() => {});
    };
    syncMaxState();
    window.addEventListener("resize", syncMaxState);
    return () => window.removeEventListener("resize", syncMaxState);
  }, [inTauri]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [userMenuOpen]);

  const handleToggleMaximize = async () => {
    await toggleMaximizeWindow();
    if (inTauri) {
      setMaximized(await isWindowMaximized());
    }
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        handleToggleMaximize();
      }}
      className="h-10 shrink-0 border-b border-[#E8E8E5] bg-[#F9F9F8] pl-[clamp(12px,1.5vw,20px)] pr-0 flex items-center justify-between gap-2 select-none relative z-50"
    >
      {/* Left: Overlay toggle (narrow screens) + Brand */}
      <div
        data-tauri-drag-region
        onMouseDown={(e) => {
          if (sidebarOpen && !(e.target as HTMLElement).closest("button")) {
            onCloseMobileSidebar();
          }
        }}
        className="flex items-center gap-2.5 min-w-0 flex-1 h-full"
      >
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className={`lg:hidden p-1.5 rounded-md transition ${
            sidebarOpen
              ? "bg-[#ECECE9] text-[#141413]"
              : "text-[#686864] hover:bg-[#ECECE9] hover:text-[#141413]"
          }`}
          aria-label={sidebarOpen ? t("收起导航栏", "Collapse sidebar") : t("展开导航栏", "Expand sidebar")}
          title={sidebarOpen ? t("收起导航栏 (Esc)", "Collapse sidebar (Esc)") : t("展开导航栏", "Expand sidebar")}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div data-tauri-drag-region className="flex items-center gap-2 min-w-0">
          <img
            src="/weave-icon.png"
            alt={t("星瀚 agent 系统", "Xinghan Agent System")}
            className="w-5 h-5 rounded-[5px] object-cover shrink-0 pointer-events-none border border-[#E5E5E1]"
          />
          <span className="text-[13px] font-semibold tracking-tight text-[#141413] pointer-events-none">
            {t("星瀚 agent 系统", "Xinghan Agent System")}
          </span>
        </div>
      </div>

      {/* Right: Status + Identity Switcher + Custom Window Controls */}
      <div className="flex items-center h-full shrink-0">
        <div className="flex items-center gap-2 pr-2.5">
          <button
            type="button"
            onClick={onOpenOpenHandsModal}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white border border-[#E5E5E1] text-[#3F3F3C] hover:border-[#CFCFC9] transition"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                kernelStatus?.engineRunning
                  ? "bg-[#16A34A]"
                  : kernelStatus?.engineStarting
                    ? "bg-[#D97706] animate-pulse-dot"
                    : kernelStatus?.kernelOnline
                      ? "bg-[#0D9488]"
                      : kernelError
                        ? "bg-[#DC2626]"
                        : openhandsOnline === true
                          ? "bg-[#16A34A]"
                          : openhandsOnline === false
                            ? "bg-[#989892]"
                            : "bg-[#D97706] animate-pulse-dot"
              }`}
            />
            <span>
              {kernelStatus?.engineRunning
                ? t("OpenHands · 运行中", "OpenHands · Running")
                : kernelStatus?.engineStarting
                  ? t("OpenHands · 启动中", "OpenHands · Starting")
                  : kernelStatus?.kernelOnline
                    ? t("内核待命 · 按需启动", "Kernel ready")
                    : kernelError
                      ? t("内核异常", "Kernel error")
                      : openhandsOnline === true
                        ? t("OpenHands · 已连接", "OpenHands · Connected")
                        : openhandsOnline === false
                          ? t("OpenHands · 未启动", "OpenHands · Idle")
                          : t("OpenHands · 检测中", "OpenHands · Checking")}
            </span>
          </button>

          {/* Real Account Menu / Login Button */}
          {isAuthenticated ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                title={t(
                  `已登录万寰/星瀚：${currentUser.name} · ${currentUser.role}`,
                  `Signed in: ${currentUser.name} · ${currentUser.role}`,
                )}
                className="rounded-full p-0.5 transition ring-1 ring-transparent hover:ring-[#D6D6D1] focus:outline-none relative"
              >
                <MemberAvatar member={currentUser} size="md" />
                <span
                  className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-[#16A34A] ring-2 ring-[#F9F9F8]"
                  aria-hidden="true"
                />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-[244px] rounded-xl border border-[#E5E5E1] bg-white shadow-lg overflow-hidden z-50">
                  <div className="px-3 py-2.5 border-b border-[#F0F0ED] bg-[#FAFAF9]">
                    <div className="flex items-center gap-2 min-w-0">
                      <MemberAvatar member={currentUser} size="sm" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[#141413] truncate">
                          {currentUser.name}
                        </div>
                        <div className="text-[11px] text-[#686864] truncate">
                          {currentUser.role}
                        </div>
                      </div>
                    </div>
                    {authEmail && (
                      <div className="mt-1.5 text-[10.5px] font-mono-code text-[#989892] truncate">
                        {authEmail}
                      </div>
                    )}
                    <div className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-medium text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] px-2 py-0.5 rounded-full">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                      {t("已连接万寰 / 星瀚账号", "Wanhuan / Xinghan linked")}
                    </div>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      disabled={isRefreshingMembers}
                      onClick={() => {
                        onRefreshMembers();
                        setUserMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-[12px] text-[#3F3F3C] hover:bg-[#FAFAF9] flex items-center gap-2 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#686864] ${
                          isRefreshingMembers ? "animate-spin" : ""
                        }`}
                      />
                      <span>
                        {t(
                          `刷新成员列表（${members.length}）`,
                          `Refresh members (${members.length})`,
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onOpenLoginModal();
                      }}
                      className="w-full px-3 py-2 text-left text-[12px] text-[#3F3F3C] hover:bg-[#FAFAF9] flex items-center gap-2"
                    >
                      <LogIn className="w-3.5 h-3.5 text-[#686864]" />
                      <span>{t("切换账号", "Switch account")}</span>
                    </button>
                    <div className="my-1 border-t border-[#F0F0ED]" />
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full px-3 py-2 text-left text-[12px] text-[#B42318] hover:bg-[#FEF2F2] flex items-center gap-2"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t("退出登录", "Sign out")}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#141413] text-white hover:bg-[#2B2B29] transition"
            >
              <LogIn className="w-3 h-3" />
              <span>{t("登录账号", "Sign in")}</span>
            </button>
          )}
        </div>

        {/* Minimal frameless window controls */}
        <div className="flex items-center h-full border-l border-[#E8E8E5]/80 dark:border-[#2E2E2A]/80">
          <button
            type="button"
            onClick={() => minimizeWindow()}
            aria-label={t("最小化", "Minimize")}
            title={t("最小化", "Minimize")}
            className="h-full w-11 flex items-center justify-center text-[#686864] hover:bg-[#ECECE9] hover:text-[#141413] transition-colors"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label={maximized ? t("还原", "Restore") : t("最大化", "Maximize")}
            title={maximized ? t("还原", "Restore") : t("最大化", "Maximize")}
            className="h-full w-11 flex items-center justify-center text-[#686864] hover:bg-[#ECECE9] hover:text-[#141413] transition-colors"
          >
            {maximized ? (
              <Copy className="w-3 h-3 -scale-x-100" strokeWidth={1.75} />
            ) : (
              <Square className="w-3 h-3" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={() => closeWindow()}
            aria-label={t("关闭", "Close")}
            title={t("关闭", "Close")}
            className="h-full w-11 flex items-center justify-center text-[#686864] hover:bg-[#E5484D] hover:text-white transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </header>
  );
}
