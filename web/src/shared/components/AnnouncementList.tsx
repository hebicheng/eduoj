import { Clock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Modal, RichText } from '../ui';

export type AnnouncementListItem = {
  id: string;
  /** 文字或图标节点（图标时 .avatar 内居中渲染） */
  avatar: string | ReactNode;
  tone?: string;
  name: string;
  group: string;
  time: string;
  title: string;
  preview: string;
  body?: string;
  /** 公告范围：system | course | contest（详情接口返回，用于「进入课程/比赛」按钮） */
  scope?: string;
  /** 课程/比赛 id（scope=course/contest 时） */
  targetId?: string | null;
};

export function AnnouncementList({
  announcements,
  onOpen,
  showTitle = false,
  actions,
}: {
  announcements: AnnouncementListItem[];
  onOpen: (announcement: AnnouncementListItem) => void;
  showTitle?: boolean;
  actions?: (announcement: AnnouncementListItem) => ReactNode;
}) {
  return (
    <div className="ann-list">
      {announcements.map((announcement) => (
        <div
          className="ann"
          role="button"
          tabIndex={0}
          key={announcement.id}
          onClick={() => onOpen(announcement)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onOpen(announcement);
            }
          }}
        >
          <span className="ann-avatar">{announcement.avatar}</span>
          <span className="c">
            <b>{showTitle ? announcement.title : announcement.name}</b>
            <p>{announcement.preview}</p>
            <small><Clock />{announcement.time} · {announcement.group}</small>
          </span>
          {actions ? <span className="ann-actions" onClick={(event) => event.stopPropagation()}>{actions(announcement)}</span> : null}
        </div>
      ))}
    </div>
  );
}

export function AnnouncementDetailModal({
  announcement,
  onClose,
  actions,
  headerAction,
}: {
  announcement: AnnouncementListItem | null;
  onClose: () => void;
  actions?: (announcement: AnnouncementListItem) => ReactNode;
  /** 标题栏按钮（关闭按钮左侧，「进入课程/进入比赛」） */
  headerAction?: (announcement: AnnouncementListItem) => ReactNode;
}) {
  return (
    <Modal
      title={announcement?.title || '公告详情'}
      open={Boolean(announcement)}
      onClose={onClose}
      wide
      headerExtra={announcement && headerAction ? headerAction(announcement) : undefined}
    >
      {announcement ? (
        <article className="ann-detail">
          <div className="ann-detail-meta">
            <span className="ann-avatar">{announcement.avatar}</span>
            <span className="ann-detail-author">{announcement.name}</span>
            <small><Clock />{announcement.time} · {announcement.group}</small>
          </div>
          <RichText text={announcement.body || announcement.preview} />
          {actions ? <div className="ann-detail-actions">{actions(announcement)}</div> : null}
        </article>
      ) : null}
    </Modal>
  );
}
