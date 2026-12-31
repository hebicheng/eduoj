import { RequestFailure } from '../../../shared/components/RequestFailure';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ArrowLeft, Info, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { currentAppRoute, forceNavigate, navigate } from '../../../shared/lib/router';
import { useLeaveGuard } from '../../../shared/hooks/useLeaveGuard';
import { Badge, Button, ConfirmDialog, EmptyState } from '../../../shared/ui';
import type { Contest, User } from '../../../shared/types';
import { contestStatusMeta, contestVisibilityMeta } from '../components/contestManageCells';
import { AnnouncementManagePanel } from '../../../shared/components/AnnouncementManagePanel';
import { CreateFirstCard } from '../../../shared/components/CreateFirstCard';
import { FirstRunGuide } from '../../../shared/components/FirstRunGuide';
import { BasicContestForm } from './components/BasicContestForm';
import { ContestEditTabs } from './components/ContestEditTabs';
import { ContestProblemsEditor } from './components/ContestProblemsEditor';
import { ContestRulesPanel } from './components/ContestRulesPanel';
import type { ContestDraft, EditTab, ToastFn } from './types';
import { defaultContestDraft, deriveContestStatusPreview, isDirty, normalizeDraftPatch, toDraft } from './utils/draft';

export function ContestEditPage({ contestId, user, toast, superMode = false }: { contestId: string; user: User; toast: ToastFn; superMode?: boolean }) {
  const isNew = contestId === 'new';
  const routeTab = (() => {
    const search = currentAppRoute().split('?')[1] ?? '';
    const tab = new URLSearchParams(search).get('tab');
    return tab === 'rules' || tab === 'problems' || tab === 'announcements' ? tab : 'basic';
  })();
  const [contest, setContest] = useState<Contest | null>(null);
  const [draft, setDraft] = useState<ContestDraft | null>(null);
  // 已保存的表单快照：draft 与之比较得到 dirty（仅编辑态存在；新建态无 dirty 概念）
  const [savedDraft, setSavedDraft] = useState<ContestDraft | null>(null);
  const [tab, setTab] = useState<EditTab>(routeTab);
  const [announcementCount, setAnnouncementCount] = useState(0);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 仅"刚创建跳转"的那一次会话显示配置引导；关闭后从 URL 移除 fresh 标记
  const [firstRunOpen, setFirstRunOpen] = useState(
    () => new URLSearchParams(currentAppRoute().split('?')[1] ?? '').get('fresh') === '1' && !isNew,
  );
  // 未保存修改时的离开确认目标路径
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);

  useEffect(() => {
    setTab(routeTab);
  }, [routeTab]);

  useEffect(() => {
    setLoadError(null);
    setLoading(true);
    Promise.resolve()
      .then(() => {
        if (isNew) {
          setContest(null);
          setDraft(defaultContestDraft());
          setSavedDraft(null);
          setAnnouncementCount(0);
          return null;
        }
        return api.getContestManage(contestId).then((loadedContest) => {
          setContest(loadedContest);
          const loadedDraft = toDraft(loadedContest);
          setDraft(loadedDraft);
          setSavedDraft(structuredClone(loadedDraft));
          api.listContestAnnouncements(contestId).then((list) => setAnnouncementCount(list.length)).catch(() => setAnnouncementCount(0));
          return null;
        });
      })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [contestId, isNew, superMode, loadAttempt]);

  const canSave = Boolean(draft?.title.trim() && draft?.startAt && draft?.endAt);
  const problemCount = contest?.problems.length ?? 0;
  // 编辑态 dirty：有未保存的表单修改才允许保存；新建态按钮常亮（点了即创建）
  const dirty = Boolean(!isNew && draft && savedDraft && isDirty(draft, savedDraft));
  // 全局离开守卫：浏览器后退 / 站内 navigate 离开时拦截（刷新/关闭由 beforeunload 覆盖）
  useLeaveGuard(dirty);

  // 未保存离开保护：浏览器刷新/关闭时拦截
  useEffect(() => {
    if (isNew) return;
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, isNew]);

  // 页面内返回：有未保存修改时先确认（赛题/公告/封榜等即时操作已生效，不受影响）
  const handleLeave = (path: string) => {
    if (!isNew && dirty) {
      setLeaveTarget(path);
      return;
    }
    navigate(path);
  };

  /**
   * 即时操作（赛题增删、当前封榜、公告）回填 contest 时，只同步运行时字段
   * （freeze.active / autoTriggeredAt），保留表单字段的未保存修改——
   * 否则 syncContest 整表重置 draft 会静默丢弃 basic/rules 里尚未保存的修改。
   */
  const syncContest = (saved: Contest) => {
    setContest(saved);
    const savedDraftView = toDraft(saved);
    const mergeRuntime = (prev: ContestDraft | null): ContestDraft | null => {
      if (!prev) return prev;
      return {
        ...prev,
        competitive: {
          ...prev.competitive,
          freeze: {
            ...prev.competitive.freeze,
            active: savedDraftView.competitive.freeze.active,
            autoTriggeredAt: savedDraftView.competitive.freeze.autoTriggeredAt,
          },
        },
      };
    };
    setDraft(mergeRuntime);
    setSavedDraft((prev) => (prev ? mergeRuntime(prev) : prev));
  };

  const save = async () => {
    if (!draft || !canSave) return;
    setSaving(true);
    try {
      const saved = isNew
        ? await api.createContest(normalizeDraftPatch(draft))
        : await api.updateContest(contestId, normalizeDraftPatch(draft));
      syncContest(saved);
      // 保存成功后快照取后端返回的规范化视图（title trim、空值归一），确保 dirty 立即清零
      setSavedDraft(structuredClone(toDraft(saved)));
      if (isNew) {
        toast('success', '比赛已创建，去配置赛题吧');
        navigate(`/${superMode ? 'super' : 'admin'}/contests/${saved.id}/edit?tab=basic&fresh=1`, { replace: true });
      } else {
        toast('success', '比赛配置已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const closeFirstRun = () => {
    setFirstRunOpen(false);
    // 移除 URL 上的 fresh 标记，刷新页面不再重复弹出
    const path = currentAppRoute().split('?')[0];
    navigate(path, { replace: true });
  };

  if (loading) return <Skeleton layout="form" label="正在加载比赛" />;
  if (loadError || !draft) return <RequestFailure resource="比赛" error={loadError} retry={() => setLoadAttempt(n => n + 1)}
    backHref={`/${superMode ? 'super' : 'admin'}/contests`} backLabel="返回比赛列表" />;

  const previewStatus = deriveContestStatusPreview(draft, contest?.status ?? 'waiting');
  const status = contestStatusMeta(previewStatus);
  const visibility = contestVisibilityMeta(draft.visibility);

  return (
    <div>
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回" onClick={() => handleLeave(superMode ? '/super/contests' : '/admin/contests')} />
        <div className="copy">
          <h2>{draft.title || '未命名比赛'}</h2>
          <p>{isNew ? '只需填写基本信息并创建比赛，创建后即可配置赛题、规则与公告。' : '配置比赛信息、赛题和发布规则。基础配置点击保存后写回后端。'}</p>
        </div>
        <div className="head-actions">
          <Badge tone={status.tone}>{status.label}</Badge>
          <Badge tone={visibility.tone}>{visibility.label}</Badge>
          <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || (!isNew && !dirty) || saving} onClick={save}>
            {saving ? (isNew ? '创建中' : '保存中') : isNew ? '创建比赛' : '保存配置'}
          </Button>
        </div>
      </div>

      {firstRunOpen && !isNew ? (
        <FirstRunGuide
          title="比赛已创建，完成配置即可开赛"
          active={tab}
          steps={[
            { key: 'basic', label: '基本信息已创建', state: 'done' },
            { key: 'problems', label: '添加第一道赛题', state: 'active' },
            { key: 'rules', label: '设置规则与封榜', state: 'todo' },
            { key: 'announcements', label: '发布公告（可选）', state: 'todo' },
          ]}
          onJump={setTab}
          onClose={closeFirstRun}
        />
      ) : null}

      <ContestEditTabs
        active={tab}
        problemCount={problemCount}
        announcementCount={announcementCount}
        lockedKeys={isNew ? ['problems', 'announcements'] : []}
        onChange={setTab}
      />

      {tab === 'basic' ? <BasicContestForm draft={draft} setDraft={setDraft} formatLocked={!isNew} toast={toast} /> : null}
      {tab === 'rules' ? <ContestRulesPanel draft={draft} setDraft={setDraft} contest={contest} onContestChange={syncContest} toast={toast} /> : null}
      {tab === 'problems' ? (
        contest
          ? (
            <>
              <div className="edit-notes-bar"><Info /> 赛题的导入、移除、新建，以及题号、别名、可见性的修改均即时生效，无需保存。</div>
              <ContestProblemsEditor contest={contest} setContest={syncContest} toast={toast} superMode={superMode} />
            </>
          )
          : <CreateFirstCard
              title="先创建比赛，再配置赛题"
              detail="保存基础信息并生成正式比赛后，才可导入题库题、新建赛题和调整题号。"
              onGoBasic={() => setTab('basic')}
            />
      ) : null}
      {tab === 'announcements' ? (
        isNew ? (
          <CreateFirstCard
            title="先创建比赛，再发布公告"
            detail="新建比赛还没有正式记录，保存基础信息后才可以发布比赛公告。"
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <>
            <div className="edit-notes-bar"><Info /> 公告发布、编辑与隐藏即时生效。</div>
            <AnnouncementManagePanel
            title="比赛公告"
            canManage
            toast={toast}
            emptyDetail="发布公告后，已参赛用户会自动收到站内通知。"
            adapter={{
              list: () => api.listContestAnnouncements(contestId),
              create: (payload) => api.createContestAnnouncement(contestId, payload),
              update: (id, patch) => api.updateContestAnnouncement(contestId, id, patch),
              remove: (id) => api.deleteContestAnnouncement(contestId, id),
            }}
          />
          </>
        )
      ) : null}
      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="有未保存的修改"
        detail="离开后，基本信息与规则设置中尚未保存的修改将丢失；赛题、公告、封榜等即时操作已经生效，不会回退。"
        confirmText="放弃修改并离开"
        danger
        onCancel={() => setLeaveTarget(null)}
        onConfirm={() => {
          const target = leaveTarget;
          setLeaveTarget(null);
          if (target) forceNavigate(target);
        }}
      />
    </div>
  );
}
