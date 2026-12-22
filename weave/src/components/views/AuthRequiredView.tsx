import { LogIn, ShieldCheck } from "lucide-react";
import { useI18n } from "../../services/i18n";

interface AuthRequiredViewProps {
  onOpenLogin: () => void;
}

export function AuthRequiredView({ onOpenLogin }: AuthRequiredViewProps) {
  const { t } = useI18n();
  return (
    <main className="flex-1 min-w-0 flex items-center justify-center bg-white p-6">
      <div className="codex-card max-w-md w-full p-7 text-center space-y-4">
        <div className="w-11 h-11 mx-auto rounded-xl bg-[#141413] text-white flex items-center justify-center">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-[16px] font-semibold text-[#141413]">
            {t("登录后协同办公", "Sign in to collaborate")}
          </h1>
          <p className="text-[12.5px] leading-relaxed text-[#686864]">
            {t(
              "请使用万寰 / 星瀚企业账号登录，以实时同步团队任务、审批收件箱与成员列表。",
              "Sign in with your Wanhuan / Xinghan account to sync real tasks, approvals, and team members.",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenLogin}
          className="codex-btn-primary w-full py-2.5 rounded-lg text-[13px] font-medium inline-flex items-center justify-center gap-1.5"
        >
          <LogIn className="w-4 h-4" />
          <span>{t("打开浏览器授权登录", "Sign in with browser")}</span>
        </button>
      </div>
    </main>
  );
}
