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
