import type { CompetitiveConfig, Contest, ContestPersistPayload, ContestStatus } from '../../../../shared/types';
import type { ContestDraft } from '../types';

export function defaultContestDraft(): ContestDraft {
  return {
    title: '',
    description: '',
    format: 'ACM',
    visibility: 'private',
    password: '',
    startAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    endAt: new Date(Date.now() + 27 * 3600 * 1000).toISOString(),
    allowVirtual: true,
    rated: false,
    examMode: false,
    competitive: {
      penaltyMinutes: 20,
      ceCountsPenalty: false,
      oiScoring: 'best_total',
      judgeReportMode: 'realtime',
      resultVisibility: 'cases',
      freeze: { enabled: false, freezeMinutes: 60, hideOwnResult: false, active: false, autoTriggeredAt: null },
      interaction: {
        clarificationEnabled: true,
        problemDiscussionEnabled: false,
        showOthersCodeAfterEnd: false,
      },
    },
  };
}

export function toDraft(contest: Contest): ContestDraft {
  return {
    title: contest.title,
    description: contest.description,
    format: contest.format,
    visibility: contest.visibility,
    password: contest.password ?? '',
    startAt: contest.startAt,
    endAt: contest.endAt,
    allowVirtual: contest.allowVirtual,
    rated: contest.rated ?? false,
    examMode: contest.examMode ?? false,
    competitive: (() => {
      const competitive = contest.competitive ?? {
        penaltyMinutes: 20,
        ceCountsPenalty: false,
        oiScoring: 'best_total' as const,
        judgeReportMode: 'realtime' as const,
        resultVisibility: contest.format === 'OI' ? 'full' : 'cases',
        freeze: { enabled: false, freezeMinutes: 60, hideOwnResult: false, active: false, autoTriggeredAt: null },
        interaction: {
          clarificationEnabled: true,
          problemDiscussionEnabled: false,
          showOthersCodeAfterEnd: false,
        },
      };
      const legacyCompetitive = competitive as CompetitiveConfig & {
        discussionEnabled?: boolean;
        showOthersCodeAfterEnd?: boolean;
      };
      const freeze = {
        enabled: competitive.freeze?.enabled ?? false,
        freezeMinutes: competitive.freeze?.freezeMinutes ?? 60,
        hideOwnResult: competitive.freeze?.hideOwnResult ?? false,
        active: competitive.freeze?.active ?? Boolean(contest.frozen),
        autoTriggeredAt: competitive.freeze?.autoTriggeredAt ?? null,
      };
      return {
        ...competitive,
        freeze,
        interaction: {
          clarificationEnabled: competitive.interaction?.clarificationEnabled ?? legacyCompetitive.discussionEnabled ?? true,
          problemDiscussionEnabled: competitive.interaction?.problemDiscussionEnabled ?? false,
          showOthersCodeAfterEnd: competitive.interaction?.showOthersCodeAfterEnd ?? legacyCompetitive.showOthersCodeAfterEnd ?? false,
        },
      };
    })(),
  };
}

export function normalizeDraftPatch(draft: ContestDraft): ContestPersistPayload {
  return {
    title: draft.title.trim(),
    description: draft.description,
    format: draft.format,
    visibility: draft.visibility,
    password: draft.visibility === 'password' ? (draft.password ?? '') : '',
    startAt: draft.startAt,
    endAt: draft.endAt,
    allowVirtual: draft.allowVirtual ?? true,
    rated: draft.rated ?? false,
    examMode: draft.examMode ?? false,
    competitive: draft.competitive,
  };
}

export function toDatetimeLocal(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDatetimeLocal(value: string) {
  return value ? new Date(value).toISOString() : '';
}

export function nextProblemLabel(count: number) {
  return String.fromCharCode(65 + count);
}

export function visibilityHint(visibility: Contest['visibility']) {
  return ({ public: '所有用户可见，可直接进入比赛', password: '需要口令才能进入比赛', private: '仅创建者与管理员可见，不在公开列表展示' } as const)[visibility];
}

/**
 * 考试模式开关互斥：
 * 开启考试模式时强制关闭「虚拟参赛 / 计入 Rating / 答疑区 / 讨论区 / 赛后互看代码」——
 * 这些能力在考试模式下不可用且不应保持选中（避免"开了却无效"的误导）。
 * 关闭考试模式仅回退 examMode，其余开关值保留（可由用户重新配置）。
 */
export function applyExamMode(draft: ContestDraft, checked: boolean): ContestDraft {
  if (!checked) return { ...draft, examMode: false };
  return {
    ...draft,
    examMode: true,
    allowVirtual: false,
    rated: false,
    competitive: {
      ...draft.competitive,
      interaction: {
        ...draft.competitive.interaction,
        clarificationEnabled: false,
        problemDiscussionEnabled: false,
        showOthersCodeAfterEnd: false,
      },
    },
  };
}

// v2: 无 draft,waiting 由创建直接写入
export function deriveContestStatusPreview(draft: Pick<ContestDraft, 'startAt' | 'endAt'>, fallback: ContestStatus = 'waiting'): ContestStatus {
  if (fallback === 'archived') return fallback;
  const startAt = new Date(draft.startAt).getTime();
  const endAt = new Date(draft.endAt).getTime();
  const now = Date.now();
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) return fallback;
  if (now < startAt) return 'waiting';
  if (now >= endAt) return 'ended';
  return 'running';
}

/**
 * 表单 dirty 检测：比较 draft 与已保存快照，忽略运行时字段。
 * freeze.active / freeze.autoTriggeredAt 由「当前封榜」等即时操作直接写后端并即时回填，
 * 不参与表单 dirty，避免即时操作制造虚假的"未保存修改"。
 */
function stripRuntimeFields(draft: ContestDraft) {
  return {
    ...draft,
    competitive: {
      ...draft.competitive,
      freeze: {
        ...draft.competitive.freeze,
        active: undefined,
        autoTriggeredAt: undefined,
      },
    },
  };
}

export function isDirty(draft: ContestDraft, saved: ContestDraft): boolean {
  // 时间字段归一化：fromDatetimeLocal 用 toISOString()（带 .000Z 毫秒），与后端原始 ISO（可能无毫秒/+00:00）
  // 字符串不同会导致"没改时间却恒 dirty"。统一按瞬时值比较，消除格式差异。
  const norm = (s?: string) => {
    if (!s) return '';
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toISOString();
  };
  const a = { ...stripRuntimeFields(draft), startAt: norm(draft.startAt), endAt: norm(draft.endAt) };
  const b = { ...stripRuntimeFields(saved), startAt: norm(saved.startAt), endAt: norm(saved.endAt) };
  return JSON.stringify(a) !== JSON.stringify(b);
}
