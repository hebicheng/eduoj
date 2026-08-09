import { useState } from 'react';
import { Card, Switch } from '../../../../shared/ui';
import { api } from '../../../../shared/api';
import type { CompetitiveConfig, Contest } from '../../../../shared/types';
import type { ContestDraft, ToastFn } from '../types';
import { applyExamMode, toDatetimeLocal } from '../utils/draft';

function updateCompetitive(draft: ContestDraft, patch: Partial<CompetitiveConfig>): ContestDraft {
  return { ...draft, competitive: { ...draft.competitive, ...patch } };
}

function updateFreeze(draft: ContestDraft, patch: Partial<CompetitiveConfig['freeze']>): ContestDraft {
  return updateCompetitive(draft, { freeze: { ...draft.competitive.freeze, ...patch } });
}

function updateInteraction(draft: ContestDraft, patch: Partial<CompetitiveConfig['interaction']>): ContestDraft {
  return updateCompetitive(draft, { interaction: { ...draft.competitive.interaction, ...patch } });
}

function isFrozen(contest: Contest | null | undefined, draft: ContestDraft) {
  if (typeof draft.competitive.freeze.active === 'boolean') return draft.competitive.freeze.active;
  return Boolean(contest?.frozen);
}

function formatTriggeredAt(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

function formatFreezeAt(endAt: string, minutes: number) {
  const endAtMillis = new Date(endAt).getTime();
  if (!Number.isFinite(endAtMillis)) return null;
  return new Date(endAtMillis - minutes * 60_000).toLocaleString('zh-CN', { hour12: false });
}

export function ContestRulesPanel({
  draft,
  setDraft,
  contest,
  onContestChange,
  toast,
}: {
  draft: ContestDraft;
  setDraft: (draft: ContestDraft) => void;
  contest?: Contest | null;
  onContestChange?: (contest: Contest) => void;
  toast?: ToastFn;
}) {
  const freeze = draft.competitive.freeze;
  const [freezeBusy, setFreezeBusy] = useState(false);
  const [pendingUnfreeze, setPendingUnfreeze] = useState(false);
  const [autoFreezeNotice, setAutoFreezeNotice] = useState<string | null>(null);
  const [manualFreezeAt, setManualFreezeAt] = useState('');
  const [manualFreezeNotice, setManualFreezeNotice] = useState<string | null>(null);
  const frozen = isFrozen(contest, draft);
  const autoTriggeredAt = formatTriggeredAt(freeze.autoTriggeredAt);
  const plannedFreezeAt = formatFreezeAt(draft.endAt, freeze.freezeMinutes);
  const savedAutoFreezeEnabled = Boolean(contest?.competitive?.freeze?.enabled);
  const autoFreezeConfigVisible = freeze.enabled;
  const examModeLocked = Boolean(contest && contest.status !== 'waiting');

  const setAutoFreezeEnabled = (enabled: boolean) => {
    if (!enabled) {
      setDraft(updateFreeze(draft, { enabled: false, autoTriggeredAt: freeze.autoTriggeredAt }));
      setAutoFreezeNotice(null);
      return;
    }
    const endAt = new Date(draft.endAt).getTime();
    const freezeAt = endAt - freeze.freezeMinutes * 60_000;
    if (!Number.isFinite(endAt) || endAt <= Date.now()) {
      setAutoFreezeNotice('比赛已结束，不能启用赛末自动封榜；请使用“当前封榜”手动控制。');
      return;
    }
    if (Date.now() >= freezeAt) {
      const earliestFreezeAt = Date.now() + 60_000;
      if (earliestFreezeAt >= endAt) {
        setAutoFreezeNotice('比赛即将结束，无法设置未来的自动封榜时间；请使用“当前封榜”手动控制。');
        return;
      }
      const freezeMinutes = Math.max(1, Math.ceil((endAt - earliestFreezeAt) / 60_000));
      setDraft(updateFreeze(draft, { enabled: true, freezeMinutes, autoTriggeredAt: null }));
      setAutoFreezeNotice('原自动封榜时间已过，已调整为最近可选的未来时间。');
      return;
    }
    setDraft(updateFreeze(draft, { enabled: true, autoTriggeredAt: null }));
    setAutoFreezeNotice(null);
  };

  const setAutoFreezeAt = (value: string) => {
    const endAt = new Date(draft.endAt).getTime();
    const freezeAt = new Date(value).getTime();
    if (!Number.isFinite(endAt) || !Number.isFinite(freezeAt)) {
      setAutoFreezeNotice('请先填写有效的比赛结束时间和自动封榜时间。');
      return;
    }
    if (freezeAt >= endAt) {
      setAutoFreezeNotice('自动封榜时间必须早于比赛结束时间。');
      return;
    }
    const freezeMinutes = Math.max(1, Math.ceil((endAt - freezeAt) / 60_000));
    if (freezeAt <= Date.now()) {
      setAutoFreezeNotice('自动封榜时间只能选择当前时间之后。');
      return;
    }
    setDraft(updateFreeze(draft, { enabled: true, freezeMinutes, autoTriggeredAt: null }));
    setAutoFreezeNotice(null);
  };

  const applyRuntimeFreeze = async (next: boolean) => {
    if (!contest || !onContestChange) {
      setDraft(updateFreeze(draft, { active: next }));
      return;
    }
    if (next && manualFreezeAt) {
      const selected = new Date(manualFreezeAt).getTime();
      const startAt = new Date(draft.startAt).getTime();
      if (!Number.isFinite(selected) || selected > Date.now()) {
        setManualFreezeNotice('截断时间只能选择当前时刻或过去的时间。');
        return;
      }
      if (Number.isFinite(startAt) && selected < startAt) {
        setManualFreezeNotice('截断时间不能早于比赛开始时间。');
        return;
      }
    }
    setFreezeBusy(true);
    try {
      const saved = next
        ? await api.freezeContest(contest.id, {
          hideOwnResult: freeze.hideOwnResult,
          freezeAt: manualFreezeAt ? new Date(manualFreezeAt).toISOString() : undefined,
        })
        : await api.unfreezeContest(contest.id);
      onContestChange(saved);
      setDraft(updateFreeze(draft, {
        active: Boolean(saved.frozen || saved.competitive?.freeze?.active),
        enabled: saved.competitive?.freeze?.enabled ?? freeze.enabled,
        freezeMinutes: saved.competitive?.freeze?.freezeMinutes ?? freeze.freezeMinutes,
        hideOwnResult: saved.competitive?.freeze?.hideOwnResult ?? freeze.hideOwnResult,
      }));
      toast?.('success', next ? '已封榜' : '已解封榜单并恢复实时榜');
      setManualFreezeNotice(null);
    } catch (e) {
      toast?.('error', e instanceof Error ? e.message : String(e));
    } finally {
      setFreezeBusy(false);
    }
  };

  const setRuntimeFreeze = (next: boolean) => {
    if (next === frozen || freezeBusy) return;
    if (!next && savedAutoFreezeEnabled) {
      setPendingUnfreeze(true);
      return;
    }
    void applyRuntimeFreeze(next);
  };

  return (
    <div className="flex col gap-16">
      <Card className="card-pad contest-edit-card">
        <h3>竞赛规则</h3>
        <div className="edit-form-grid mt-16">
          <div className="form-field span-2">
            <span>判题返回模式</span>
            <div className="segmented">
              {([
                ['realtime', '实时返回'],
                ['batch', '批量返回'],
              ] as Array<[NonNullable<CompetitiveConfig['judgeReportMode']>, string]>).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={(draft.competitive.judgeReportMode ?? 'realtime') === value ? 'active' : ''}
                  onClick={() => setDraft(updateCompetitive(draft, { judgeReportMode: value }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="form-field">
            <span>ACM 罚时（分钟）</span>
            <input
              className="input"
              type="number"
              min={0}
              value={draft.competitive.penaltyMinutes}
              onChange={(e) => setDraft(updateCompetitive(draft, { penaltyMinutes: Number(e.target.value) || 0 }))}
            />
          </label>
          {draft.format === 'OI' ? (
            <div className="form-field">
              <span>OI 计分方式</span>
              <div className="segmented">
                {([
                  ['best_total', '历史最高总分'],
                  ['last_submission', '最后一次提交'],
                ] as Array<[NonNullable<CompetitiveConfig['oiScoring']>, string]>).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={(draft.competitive.oiScoring ?? 'best_total') === value ? 'active' : ''}
                    onClick={() => setDraft(updateCompetitive(draft, { oiScoring: value }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="card-pad contest-edit-card">
        <h3>封榜</h3>
        <div className="form-field mt-8">
          <span>封榜强度</span>
          <div className="segmented">
            <button
              type="button"
              className={freeze.hideOwnResult ? '' : 'active'}
              onClick={() => setDraft(updateFreeze(draft, { hideOwnResult: false }))}
              disabled={frozen}
            >
              仅冻结公开榜单
            </button>
            <button
              type="button"
              className={freeze.hideOwnResult ? 'active' : ''}
              onClick={() => setDraft(updateFreeze(draft, { hideOwnResult: true }))}
              disabled={frozen}
            >
              同时隐藏本人结果
            </button>
          </div>
          <p className="muted">该配置仅在手动或自动封榜实际生效时使用，不会单独隐藏个人提交结果。封榜期间不可修改，需先解封后调整。</p>
        </div>

        <div className="work-item mt-8">
          <div>
            <b>当前封榜</b>
            <p className="muted">开启后立即按上方强度封榜；关闭后解封并重放榜单。与比赛列表菜单共用同一状态。</p>
          </div>
          <div className="sp" />
          <Switch
            checked={frozen}
            onChange={setRuntimeFreeze}
            label={freezeBusy ? '处理中' : frozen ? '已封榜' : '未封榜'}
          />
        </div>

        {!frozen ? (
          <label className="form-field mt-8">
            <span>本次封榜截断时间</span>
            <input
              className="input"
              type="datetime-local"
              value={manualFreezeAt}
              min={toDatetimeLocal(draft.startAt)}
              max={toDatetimeLocal(new Date().toISOString())}
              disabled={freezeBusy}
              onChange={(event) => { setManualFreezeAt(event.target.value); setManualFreezeNotice(null); }}
            />
            <p className="muted">留空即以打开开关的时刻截断；可选择比赛开始后至当前时刻的任意时间。解封后再次封榜会创建新的截断点。</p>
            {manualFreezeNotice ? <p className="form-error">{manualFreezeNotice}</p> : null}
          </label>
        ) : null}

        {pendingUnfreeze ? (
          <div className="muted mt-8">
            <p>解除当前封榜不会取消已保存的自动封榜计划。若要取消计划，请关闭“赛末自动封榜”并保存配置。</p>
            <div className="flex gap-8 mt-8">
              <button type="button" className="btn btn-sm" onClick={() => { setPendingUnfreeze(false); void applyRuntimeFreeze(false); }}>继续解封</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPendingUnfreeze(false)}>取消</button>
            </div>
          </div>
        ) : null}

        <div className="work-item">
          <div>
            <b>赛末自动封榜</b>
            <p className="muted">按上方封榜强度，在指定时间自动封榜一次；触发后策略会自动关闭。</p>
          </div>
          <div className="sp" />
          <Switch
            checked={freeze.enabled}
            onChange={setAutoFreezeEnabled}
            label={autoTriggeredAt ? '重新安排自动封榜' : '启用自动封榜'}
          />
        </div>

        {autoFreezeConfigVisible ? (
          <div className="edit-form-grid mt-8">
            <label className="form-field">
              <span>自动封榜时间</span>
              <input
                className="input"
                type="datetime-local"
                value={plannedFreezeAt ? toDatetimeLocal(new Date(new Date(draft.endAt).getTime() - freeze.freezeMinutes * 60_000).toISOString()) : ''}
                min={toDatetimeLocal(new Date(Date.now() + 60_000).toISOString())}
                max={toDatetimeLocal(draft.endAt)}
                onChange={(e) => setAutoFreezeAt(e.target.value)}
              />
            </label>
            <div className="form-field">
              <span>距比赛结束</span>
              <div className="input contest-freeze-duration">{freeze.freezeMinutes} 分钟</div>
            </div>
          </div>
        ) : null}
        {autoFreezeConfigVisible ? <p className="muted mt-8">修改自动封榜配置后，请点击页面顶部“保存配置”使计划生效。</p> : null}
        {autoTriggeredAt ? <p className="muted mt-8">本次自动封榜已于 {autoTriggeredAt} 执行，策略已自动关闭；重新开启并保存后可重新安排一次。</p> : null}
        {autoFreezeNotice ? <p className="muted mt-8">{autoFreezeNotice}</p> : null}
      </Card>

      <Card className="card-pad contest-edit-card">
        <h3>考试模式</h3>
        <div className="work-item mt-8">
          <div>
            <b>启用受控考试工作台</b>
            <p className="muted">选手进入题目时确认入场；题内导航、行为审计与管理员考试台将启用。考试模式不支持虚拟赛与 Rating。</p>
          </div>
          <div className="sp" />
          <Switch
            checked={draft.examMode ?? false}
            disabled={examModeLocked}
            onChange={(checked) => setDraft(applyExamMode(draft, checked))}
            label="开启考试模式"
          />
        </div>
        {examModeLocked ? <p className="muted mt-8">比赛已开始或已结束，考试模式不能再调整。</p> : null}
      </Card>

      <Card className="card-pad contest-edit-card">
        <h3>比赛行为</h3>
        <div className="work-item mt-8">
          <div>
            <b>开启比赛答疑区</b>
            <p className="muted">{draft.examMode ? '考试模式下不可用：答疑区对考生不可见。' : '选手可在比赛详情页提问，管理员回复会带官方标识。'}</p>
          </div>
          <div className="sp" />
          <Switch
            checked={draft.competitive.interaction.clarificationEnabled}
            onChange={(checked) => setDraft(updateInteraction(draft, { clarificationEnabled: checked }))}
            label="开启比赛答疑区"
            disabled={draft.examMode}
          />
        </div>
        <div className="work-item">
          <div>
            <b>开启答题讨论区</b>
            <p className="muted">{draft.examMode ? '考试模式下不可用：解题页不展示“题解/讨论”入口。' : '控制比赛解题页的“题解”和“讨论”标签及对应接口。'}</p>
          </div>
          <div className="sp" />
          <Switch
            checked={draft.competitive.interaction.problemDiscussionEnabled}
            onChange={(checked) => setDraft(updateInteraction(draft, { problemDiscussionEnabled: checked }))}
            label="开启答题讨论区"
            disabled={draft.examMode}
          />
        </div>
        <div className="work-item">
          <div>
            <b>赛后开放互看代码</b>
            <p className="muted">{draft.examMode ? '考试模式下不可用：考生之间不开放互看代码。' : '比赛结束后允许查看其他选手代码。'}</p>
          </div>
          <div className="sp" />
          <Switch
            checked={draft.competitive.interaction.showOthersCodeAfterEnd}
            onChange={(checked) => setDraft(updateInteraction(draft, { showOthersCodeAfterEnd: checked }))}
            label="赛后开放互看代码"
            disabled={draft.examMode}
          />
        </div>
      </Card>

    </div>
  );
}
