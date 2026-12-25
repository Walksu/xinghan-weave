import { useEffect, useState } from "react";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { LoginModal } from "./components/modals/LoginModal";
import { NewTaskModal } from "./components/modals/NewTaskModal";
import { OpenHandsModal } from "./components/modals/OpenHandsModal";
import { PluginModal } from "./components/modals/PluginModal";
import { Toast } from "./components/ui/Toast";
import { AuthRequiredView } from "./components/views/AuthRequiredView";
import { InboxView } from "./components/views/InboxView";
import { SettingsView } from "./components/views/SettingsView";
import { TaskDetailView } from "./components/views/TaskDetailView";
import { TaskListView } from "./components/views/TaskListView";
import { useWeaveStore } from "./hooks/useWeaveStore";
import { I18nProvider } from "./services/i18n";
import type { AgentComposerMeta } from "./types/weave";

export function App() {
  const store = useWeaveStore();
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [ohModalOpen, setOhModalOpen] = useState(false);
  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [pluginModalOpen, setPluginModalOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  const selectedDept = store.departments.find((d) => d.id === store.selectedDeptId);

  useEffect(() => {
    if (!sidebarMobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarMobileOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setSidebarMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [sidebarMobileOpen]);

  const handleOpenNewTask = () => {
    if (!store.isAuthenticated) {
      setLoginModalOpen(true);
      store.showToast(
        store.settings.language === "en-US"
          ? "Please sign in first to create a task"
          : "请先登录万寰 / 星瀚账号后再发起任务",
      );
      return;
    }
    setNewTaskModalOpen(true);
  };

  return (
    <I18nProvider lang={store.settings.language}>
      <div className="h-screen overflow-hidden flex flex-col bg-white text-[#141413]">
      <TopBar
        members={store.members}
        currentUser={store.currentUser}
        isAuthenticated={store.isAuthenticated}
        authEmail={store.authEmail}
        isRefreshingMembers={store.isRefreshingMembers}
        openhandsOnline={store.openhandsOnline}
        kernelStatus={store.kernelStatus}
        kernelError={store.kernelError}
        sidebarOpen={sidebarMobileOpen}
        onOpenLoginModal={() => setLoginModalOpen(true)}
        onLogout={store.logoutWanhuan}
        onRefreshMembers={store.refreshWanhuanMembers}
        onToggleMobileSidebar={() => setSidebarMobileOpen((v) => !v)}
        onCloseMobileSidebar={() => setSidebarMobileOpen(false)}
        onOpenOpenHandsModal={() => setOhModalOpen(true)}
      />

      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <Sidebar
          openMobile={sidebarMobileOpen}
          activeView={store.activeView}
          selectedDeptId={store.selectedDeptId}
          selectedTaskId={store.selectedTaskId}
          pendingApprovalCount={store.pendingMyApprovalCount}
          currentUserId={store.currentUserId}
          members={store.members}
          departments={store.departments}
          canManageDepartments={store.canManageDepartments}
          tasks={store.tasks}
          onCloseMobile={() => setSidebarMobileOpen(false)}
          onOpenNewTask={handleOpenNewTask}
          onOpenPluginModal={() => setPluginModalOpen(true)}
          onSelectGlobalNav={store.selectGlobalNav}
          onSelectDept={store.selectDepartment}
          onSelectTask={store.openTask}
          onDeleteTask={store.removeTask}
        />

        {store.activeView === "settings" ? (
          <SettingsView
            settings={store.settings}
            departments={store.departments}
            canManageDepartments={store.canManageDepartments}
            isAuthenticated={store.isAuthenticated}
            currentUser={store.currentUser}
            authEmail={store.authEmail}
            autostartEnabled={store.autostartEnabled}
            lastSyncedAt={store.lastSyncedAt}
            isSyncingData={store.isSyncingData}
            kernelConnUrl={store.kernelConnUrl}
            kernelStatus={store.kernelStatus}
            kernelError={store.kernelError}
            onStartEngine={store.startEngine}
            onStopEngine={store.stopEngine}
            onRestartKernel={store.restartKernel}
            onSave={store.saveSettings}
            onReset={store.resetSettings}
            onChangeTheme={store.setTheme}
            onChangeLanguage={store.setLanguage}
            onChangeAutostart={store.setAutostart}
            onClearCacheAndSync={store.clearCacheAndFullSync}
            onOpenPluginModal={() => setPluginModalOpen(true)}
            onNotify={store.showToast}
          />
        ) : !store.isAuthenticated && !store.isAuthChecking ? (
          <AuthRequiredView onOpenLogin={() => setLoginModalOpen(true)} />
        ) : store.activeView === "inbox" ? (
          <InboxView
            approvals={store.approvals}
            members={store.members}
            currentUserId={store.currentUserId}
            rejectingApprovalId={store.rejectingApprovalId}
            onInspectTask={store.openTask}
            onApprove={store.approveItem}
            onStartReject={store.setRejectingApprovalId}
            onCancelReject={() => store.setRejectingApprovalId(null)}
            onConfirmReject={store.confirmRejectItem}
          />
        ) : store.activeView === "all" || store.activeView === "dept" ? (
          <TaskListView
            mode={store.activeView}
            department={selectedDept}
            members={store.members}
            currentUserId={store.currentUserId}
            tasks={store.tasks}
            onOpenTask={store.openTask}
            onOpenNewTask={handleOpenNewTask}
          />
        ) : store.selectedTask ? (
          <TaskDetailView
            task={store.selectedTask}
            messages={store.selectedTaskMessages}
            isLoadingMessages={store.isLoadingMessages}
            approvals={store.approvals}
            members={store.members}
            currentUser={store.currentUser}
            kernelStatus={store.kernelStatus}
            activeLlmModel={store.settings.llmModel}
            onPauseTask={store.pauseKernelTask}
            onResumeTask={store.resumeKernelTask}
            onInterruptTask={store.interruptKernelTask}
            onUpdateVisibility={store.updateTaskVisibility}
            onDeleteTask={store.removeTask}
            onApproveApproval={store.approveItem}
            onRejectApproval={store.confirmRejectItem}
            onSendComposer={(
              text: string,
              model: string,
              meta?: AgentComposerMeta,
            ) => store.sendComposerFeedback(text, model, meta)}
          />
        ) : (
          <TaskListView
            mode="all"
            department={undefined}
            members={store.members}
            currentUserId={store.currentUserId}
            tasks={store.tasks}
            onOpenTask={store.openTask}
            onOpenNewTask={handleOpenNewTask}
          />
        )}
      </div>

      <OpenHandsModal
        open={ohModalOpen}
        task={store.selectedTask}
        kernelStatus={store.kernelStatus}
        kernelError={store.kernelError}
        kernelConnUrl={store.kernelConnUrl}
        kernelLogPath={store.kernelLogPath}
        onClose={() => setOhModalOpen(false)}
        onNotify={store.showToast}
      />
      <NewTaskModal
        open={newTaskModalOpen}
        members={store.members}
        departments={store.departments}
        defaultAssigneeId={store.currentUserId}
        onClose={() => setNewTaskModalOpen(false)}
        onSubmit={store.createTask}
      />
      <PluginModal
        open={pluginModalOpen}
        departments={store.departments}
        canManage={store.canManageDepartments}
        onClose={() => setPluginModalOpen(false)}
        onCreate={store.installPlugin}
        onUpdate={store.updateDepartment}
        onDelete={store.deleteDepartment}
      />
      <LoginModal
        open={loginModalOpen}
        serverUrl={store.settings.wanhuanApiBaseUrl}
        onClose={() => setLoginModalOpen(false)}
        onBrowserLogin={store.loginWithBrowser}
        onLogin={store.loginWanhuan}
      />
      <Toast message={store.toastMsg} />
      </div>
    </I18nProvider>
  );
}

export default App;
