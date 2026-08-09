import { ArrowLeft, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { currentAppRoute, navigate } from '../../../shared/lib/router';
import { Badge, Button, EmptyState } from '../../../shared/ui';
import type { Contest, User } from '../../../shared/types';
import { contestStatusMeta, contestVisibilityMeta } from '../components/contestManageCells';
import { AnnouncementManagePanel } from '../../../shared/components/AnnouncementManagePanel';
import { BasicContestForm } from './components/BasicContestForm';
import { ContestEditTabs } from './components/ContestEditTabs';
import { ContestProblemsEditor } from './components/ContestProblemsEditor';
import { ContestRulesPanel } from './components/ContestRulesPanel';
import type { ContestDraft, EditTab, ToastFn } from './types';
import { defaultContestDraft, deriveContestStatusPreview, normalizeDraftPatch, toDraft } from './utils/draft';

export function ContestEditPage({ contestId, user, toast, superMode = false }: { contestId: string; user: User; toast: ToastFn; superMode?: boolean }) {
  const isNew = contestId === 'new';
  const routeTab = (() => {
    const search = currentAppRoute().split('?')[1] ?? '';
    const tab = new URLSearchParams(search).get('tab');
    return tab === 'rules' || tab === 'problems' || tab === 'announcements' ? tab : 'basic';
  })();
  const [contest, setContest] = useState<Contest | null>(null);
  const [draft, setDraft] = useState<ContestDraft | null>(null);
  const [tab, setTab] = useState<EditTab>(routeTab);
  const [announcementCount, setAnnouncementCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(routeTab);
  }, [routeTab]);

  useEffect(() => {
    setLoading(true);
    Promise.resolve()
      .then(() => {
        if (isNew) {
          setContest(null);
          setDraft(defaultContestDraft());
          setAnnouncementCount(0);
          return null;
        }
        return api.getContestManage(contestId).then((loadedContest) => {
          setContest(loadedContest);
          setDraft(toDraft(loadedContest));
          api.listContestAnnouncements(contestId).then((list) => setAnnouncementCount(list.length)).catch(() => setAnnouncementCount(0));
          return null;
        });
      })
      .catch((e) => toast('error', `加载比赛失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setLoading(false));
  }, [contestId, isNew, superMode]);

  const canSave = Boolean(draft?.title.trim() && draft?.startAt && draft?.endAt);
  const problemCount = contest?.problems.length ?? 0;

  const syncContest = (saved: Contest) => {
    setContest(saved);
    setDraft(toDraft(saved));
  };

  const save = async () => {
    if (!draft || !canSave) return;
    setSaving(true);
    try {
      const saved = isNew
        ? await api.createContest(normalizeDraftPatch(draft))
        : await api.updateContest(contestId, normalizeDraftPatch(draft));
      syncContest(saved);
      if (isNew) {
        toast('success', '比赛已创建');
        navigate(`/admin/contests/${saved.id}/edit`, { replace: true });
      } else {
        toast('success', '比赛配置已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <EmptyState title="正在加载比赛" detail="正在读取比赛配置。" />;
  if (!draft) return <EmptyState title="比赛不存在" detail="请返回比赛列表检查链接是否正确。" />;

  const previewStatus = deriveContestStatusPreview(draft, contest?.status ?? 'waiting');
  const status = contestStatusMeta(previewStatus);
  const visibility = contestVisibilityMeta(draft.visibility);

  return (
    <div>
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回" onClick={() => navigate(superMode ? '/super/contests' : '/admin/contests')} />
        <div className="copy">
          <h2>{draft.title || '未命名比赛'}</h2>
          <p>{isNew ? '先填写基本信息并保存，保存后才会生成正式比赛并进入赛题配置。' : '配置比赛信息、赛题和发布规则。基础配置点击保存后写回后端。'}</p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
        <Badge tone={visibility.tone}>{visibility.label}</Badge>
        <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || saving} onClick={save}>{saving ? '保存中' : '保存配置'}</Button>
      </div>

      <ContestEditTabs active={tab} problemCount={problemCount} announcementCount={announcementCount} onChange={setTab} />

      {tab === 'basic' ? <BasicContestForm draft={draft} setDraft={setDraft} formatLocked={!isNew} /> : null}
      {tab === 'rules' ? <ContestRulesPanel draft={draft} setDraft={setDraft} contest={contest} onContestChange={syncContest} toast={toast} /> : null}
      {tab === 'problems' ? (
        contest
          ? <ContestProblemsEditor contest={contest} setContest={syncContest} toast={toast} superMode={superMode} />
          : <EmptyState title="先保存比赛，再配置赛题" detail="新建比赛还没有正式记录，保存基础信息后才可以添加题目、复制题库题和调整题号。" />
      ) : null}
      {tab === 'announcements' ? (
        isNew ? (
          <EmptyState title="先保存比赛，再发布公告" detail="新建比赛还没有正式记录，保存基础信息后才可以发布比赛公告。" />
        ) : (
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
        )
      ) : null}
    </div>
  );
}
