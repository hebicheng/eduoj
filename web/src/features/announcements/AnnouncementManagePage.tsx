import { AnnouncementManagePanel, type AnnouncementRow } from '../../shared/components/AnnouncementManagePanel';
import { api, type AnnouncementItem } from '../../shared/api';
import type { User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** AnnouncementItem（统一表，id 数字）→ 通用面板行 */
function toRow(it: AnnouncementItem): AnnouncementRow {
  return {
    id: String(it.id),
    title: it.title,
    contentMd: it.contentMd ?? '',
    pinned: it.pinned,
    hidden: it.hidden ?? false,
    authorName: null,
    createdAt: it.createdAt ?? null,
  };
}

/** 超管公告管理（/super/announcements）：系统公告增删改查 + 置顶 + 隐藏（与课程/比赛公告同一套 UI） */
export function AnnouncementManagePage({ user, toast }: { user: User; toast: ToastFn }) {
  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>公告管理</h2>
          <p>系统公告发布后全站可见并推送站内通知；隐藏后仅管理端可见。</p>
        </div>
      </div>
      <AnnouncementManagePanel
        title="系统公告"
        canManage
        toast={toast}
        emptyDetail="发布系统公告后，全站用户会自动收到站内通知。"
        adapter={{
          list: () => api.listSystemAnnouncements({ scope: 'system', includeHidden: true, pageNo: 1, pageSize: 200 }).then((items) => items.map(toRow)),
          create: (payload) => api.createAnnouncement({ scope: 'system', title: payload.title, contentMd: payload.contentMd || undefined, pinned: payload.pinned }).then(toRow),
          update: (id, patch) => api.updateAnnouncement(Number(id), patch).then(toRow),
          remove: (id) => api.deleteAnnouncement(Number(id)),
        }}
      />
    </div>
  );
}
