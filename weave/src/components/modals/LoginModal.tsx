import { useEffect, useState } from "react";
import { ExternalLink, Globe, KeyRound, Loader2, X } from "lucide-react";
import { useI18n } from "../../services/i18n";
import { cancelBrowserOAuthLogin } from "../../services/wanhuanAuth";
import { isTauriRuntime } from "../../services/windowControls";
import { Modal } from "../ui/Modal";

interface LoginModalProps {
  open: boolean;
  serverUrl: string;
  onClose: () => void;
  onBrowserLogin: () => Promise<void>;
  onLogin: (email: string, password: string) => Promise<void>;
}

export function LoginModal({
  open,
  serverUrl,
  onClose,
  onBrowserLogin,
  onLogin,
}: LoginModalProps) {
  const inTauri = isTauriRuntime();
  const { t } = useI18n();
  const [usePassword, setUsePassword] = useState(!inTauri);
  const [waitingBrowser, setWaitingBrowser] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      if (waitingBrowser) {
        cancelBrowserOAuthLogin();
      }
      setWaitingBrowser(false);
      setError(null);
      setPassword("");
      setUsePassword(!inTauri);
    }
  }, [open, inTauri]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClose = () => {
    if (waitingBrowser) {
      cancelBrowserOAuthLogin();
      setWaitingBrowser(false);
    }
    onClose();
  };

  const handleBrowserAuth = async () => {
    setWaitingBrowser(true);
    setError(null);
    try {
      await onBrowserLogin();
      setWaitingBrowser(false);
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t("浏览器授权失败，请重试", "Browser authorization failed, please retry");
      setWaitingBrowser(false);
      if (!msg.includes("已取消") && !msg.toLowerCase().includes("cancel")) {
        setError(msg);
      }
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      await onLogin(email.trim(), password);
      setPassword("");
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("登录失败，请重试", "Sign-in failed, please retry"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} maxWidthClass="max-w-sm" onClose={handleClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#141413] text-white flex items-center justify-center">
            {usePassword ? (
              <KeyRound className="w-4 h-4" />
            ) : (
              <Globe className="w-4 h-4" />
            )}
          </div>
          <div>
            <h3 className="text-[14px] font-semibold text-[#141413]">
              {t("登录星瀚 / 万寰账号", "Sign in to Xinghan / Wanhuan")}
            </h3>
            <p className="text-[11px] font-mono-code text-[#686864] truncate max-w-[230px]">
              {serverUrl}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="p-1 rounded-md text-[#989892] hover:text-[#141413] hover:bg-[#F4F4F2]"
          aria-label={t("关闭", "Close")}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!usePassword ? (
        <div className="mt-4 space-y-3">
          {waitingBrowser ? (
            <div className="rounded-xl border border-[#E8E8E5] bg-[#FAFAF9] p-4 text-center space-y-2.5">
              <Loader2 className="w-5 h-5 mx-auto text-[#141413] animate-spin" />
              <div className="text-[13px] font-medium text-[#141413]">
                {t("正在等待浏览器授权...", "Waiting for browser authorization...")}
              </div>
              <p className="text-[11.5px] leading-relaxed text-[#686864]">
                {t(
                  "已打开默认浏览器前往网页端；若已登录请点击授权，未登录请先登录，完成后会自动跳回本客户端。",
                  "Your browser is open. Approve if signed in, or sign in first and you will return automatically.",
                )}
              </p>
            </div>
          ) : (
            <p className="text-[12.5px] leading-relaxed text-[#52524E]">
              {t("点击下方按钮将唤起系统默认浏览器进行安全单点登录：", "Open your default browser for secure SSO: ")}
              <span className="text-[#141413] font-medium">
                {t("已登录可直接授权，未登录登录后自动跳回。", "Approve instantly if signed in, or log in to continue.")}
              </span>
            </p>
          )}

          {error && (
            <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-[12px] text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="pt-1 flex flex-col gap-2">
            {waitingBrowser ? (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    cancelBrowserOAuthLogin();
                    setWaitingBrowser(false);
                  }}
                  className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium"
                >
                  {t("取消等待", "Cancel")}
                </button>
                <button
                  type="button"
                  onClick={handleBrowserAuth}
                  className="codex-btn-primary px-3.5 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t("重新打开浏览器", "Reopen browser")}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleBrowserAuth}
                className="w-full codex-btn-primary px-4 py-2 rounded-lg text-[13px] font-medium inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t("打开浏览器授权登录", "Sign in with browser")}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (waitingBrowser) {
                  cancelBrowserOAuthLogin();
                  setWaitingBrowser(false);
                }
                setError(null);
                setUsePassword(true);
              }}
              className="w-full py-1 text-[11.5px] text-[#686864] hover:text-[#141413] transition"
            >
              {t("改用邮箱密码直接登录", "Use email & password instead")}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="wh-email"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("企业邮箱", "Email")}
            </label>
            <input
              id="wh-email"
              type="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@wanhuan.com"
              className="w-full rounded-lg border border-[#E2E2DF] px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            />
          </div>
          <div>
            <label
              htmlFor="wh-password"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("密码", "Password")}
            </label>
            <input
              id="wh-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("请输入账号密码", "Enter your password")}
              className="w-full rounded-lg border border-[#E2E2DF] px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-[12px] text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="pt-1 flex items-center justify-between gap-2">
            {inTauri ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setUsePassword(false);
                }}
                className="text-[11.5px] text-[#686864] hover:text-[#141413] transition"
              >
                {t("返回浏览器授权", "Back to browser SSO")}
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium"
              >
                {t("取消", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="codex-btn-primary px-4 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-50"
              >
                {submitting ? t("登录中...", "Signing in...") : t("登录并同步", "Sign in")}
              </button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
