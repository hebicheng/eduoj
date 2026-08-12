import { Info } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../../shared/api';
import { Badge, Card, MarkdownToolbarEditor, Switch } from '../../../../shared/ui';
import type { Assignment } from '../../../../shared/types';
import type { AssignmentDraft, ToastFn } from '../types';
import { fromDatetimeLocal, toDatetimeLocal } from '../utils/assignmentDraft';

export function BasicAssignmentForm({
  draft,
  setDraft,
  typeLocked = false,
  assignment = null,
  reload = () => {},
  toast = () => {},
}: {
  draft: AssignmentDraft;
  setDraft: (draft: AssignmentDraft) => void;
  typeLocked?: boolean;
  /** 已保存的作业/考试记录（提供封榜实时状态；新建时为 null） */
  assignment?: Assignment | null;
  /** 封榜/解封后刷新记录 */
  reload?: () => void;
  toast?: ToastFn;
}) {
  const isExam = draft.type === 'exam';
  const label = isExam ? '考试' : '作业';
  const frozen = assignment?.frozen === true;
  const [freezeBusy, setFreezeBusy] = useState(false);
  const [manualFreezeAt, setManualFreezeAt] = useState('');
  const [manualFreezeNotice, setManualFreezeNotice] = useState<string | null>(null);

  const setRuntimeFreeze = async (next: boolean) => {
    if (!assignment || next === frozen || freezeBusy) return;
    if (next && manualFreezeAt) {
      const selected = new Date(manualFreezeAt).getTime();
      const start = new Date(draft.startsAt).getTime();
      if (!Number.isFinite(selected) || selected > Date.now()) {
        setManualFreezeNotice('截断时间只能选择当前时刻或过去的时间。');
        return;
      }
      if (Number.isFinite(start) && selected < start) {
        setManualFreezeNotice('截断时间不能早于考试开始时间。');
        return;
      }
    }
    setFreezeBusy(true);
    try {
      if (next) {
        await api.freezeAssignment(assignment.id, {
          hideOwnResult: draft.freezeHideOwnResult,
          freezeAt: manualFreezeAt ? new Date(manualFreezeAt).toISOString() : undefined,
        });
        toast('success', '已封榜');
      } else {
        await api.unfreezeAssignment(assignment.id);
        toast('success', '已解封并恢复实时榜');
      }
      setManualFreezeNotice(null);
      reload();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setFreezeBusy(false);
    }
  };

  /** 创建态仅记录勾选（随创建提交 freeze.active）；编辑态走即时封榜 API */
  const toggleFreeze = (next: boolean) => {
    if (assignment) {
      void setRuntimeFreeze(next);
    } else {
      setDraft({ ...draft, freezeActive: next });
    }
  };

  return (
    <div className="flex col gap-16">
      <Card className="card-pad contest-edit-card">
        <h3>基本信息</h3>
        <div className="edit-form-grid mt-16">
          <label className="form-field">
            <span>{label}标题</span>
            <input
              className="input"
              value={draft.title}
              placeholder={isExam ? '例如：期中考试' : '例如：第一周编程练习'}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <div className="form-field">
            <span>类型</span>
            <div className="segmented">
              <button type="button" className={draft.type === 'homework' ? 'active' : ''} disabled={typeLocked}>作业</button>
              <button type="button" className={draft.type === 'exam' ? 'active' : ''} disabled={typeLocked}>考试</button>
            </div>
          </div>
          <label className="form-field">
            <span>开始时间</span>
            <input
              className="input"
              type="datetime-local"
              value={toDatetimeLocal(draft.startsAt)}
              onChange={(e) => setDraft({ ...draft, startsAt: fromDatetimeLocal(e.target.value) })}
            />
          </label>
          <label className="form-field">
            <span>截止时间</span>
            <input
              className="input"
              type="datetime-local"
              value={toDatetimeLocal(draft.endsAt)}
              onChange={(e) => setDraft({ ...draft, endsAt: fromDatetimeLocal(e.target.value) })}
            />
          </label>
          <div className="form-field span-2">
            <span>说明（Markdown）</span>
            <MarkdownToolbarEditor
              value={draft.description}
              onChange={(description) => setDraft({ ...draft, description })}
              height={180}
              minHeight={120}
              maxHeight={480}
              placeholder="补充作业/考试说明、注意事项等，支持 Markdown"
              toast={toast}
            />
          </div>
        </div>
      </Card>

      <Card className="card-pad contest-edit-card">
        <h3>提交规则</h3>
        <div className="flex gap-10 mt-16" style={{ alignItems: 'flex-start', background: 'var(--brand-soft)', borderRadius: 8, padding: '12px 14px' }}>
          <Info style={{ color: 'var(--brand)', flex: 'none', marginTop: 2 }} />
          <div className="muted t-sm" style={{ lineHeight: 1.7 }}>
            本{label}统一按 <b>OI 总分制</b> 计分（不计罚时、不计 Rating）：
            <br />
            · <b>OI 题</b>：按测试点部分分累计，部分通过也有分；
            <br />
            · <b>ACM 题</b>：全部测试点通过得满分，否则 0 分（无部分分）。
            <br />
            {isExam ? '考试为定时制：不可补交、无逾期概念，交卷后按最终得分计分。' : '截止前提交都计入成绩；允许补交时，截止后提交会标记「逾期」。'}
          </div>
        </div>
        {!isExam ? (
          <div className="work-item mt-16">
            <div>
              <b>截止后允许提交</b>
              <p className="muted">允许时，截止后提交仍计入成绩但标记「逾期」。</p>
            </div>
            <div className="sp" />
            <Switch
              checked={draft.allowLate}
              onChange={(checked) => setDraft({ ...draft, allowLate: checked })}
              label={draft.allowLate ? '允许（标逾期）' : '禁止'}
            />
          </div>
        ) : null}
        <div className="work-item">
          <div>
            <b>提交次数上限</b>
            <p className="muted">留空表示不限次数。设置后超出上限的提交将被拒绝。</p>
          </div>
          <div className="sp" />
          <input
            className="input"
            type="number"
            min={1}
            placeholder="不限"
            style={{ width: 120 }}
            value={draft.maxSubmissions ?? ''}
            onChange={(e) => {
              const v = e.target.value;
              setDraft({ ...draft, maxSubmissions: v ? Number(v) : null });
            }}
          />
        </div>
        <div className="work-item">
          <div>
            <b>对学生隐藏</b>
            <p className="muted">开启后学生对本次{label}不可见（列表与详情），管理端仍可配置与查看。</p>
          </div>
          <div className="sp" />
          <Switch
            checked={draft.hidden}
            onChange={(checked) => setDraft({ ...draft, hidden: checked })}
            label={draft.hidden ? '已隐藏' : '可见'}
          />
        </div>
      </Card>

      {isExam ? (
        <Card className="card-pad contest-edit-card">
          <h3>封榜</h3>
          <div className="form-field mt-8">
            <span>封榜强度</span>
            <div className="segmented">
              <button
                type="button"
                className={draft.freezeHideOwnResult ? '' : 'active'}
                onClick={() => setDraft({ ...draft, freezeHideOwnResult: false })}
                disabled={frozen}
              >
                仅冻结公开榜单
              </button>
              <button
                type="button"
                className={draft.freezeHideOwnResult ? 'active' : ''}
                onClick={() => setDraft({ ...draft, freezeHideOwnResult: true })}
                disabled={frozen}
              >
                同时隐藏本人结果
              </button>
            </div>
            <p className="muted">该配置仅在手动封榜实际生效时使用，不会单独隐藏个人提交结果。封榜期间不可修改，需先解封后调整。</p>
          </div>

          <div className="work-item mt-8">
            <div>
              <b>当前封榜</b>
              <p className="muted">
                {assignment
                  ? '开启后立即按上方强度封榜；关闭后解封并重放榜单。'
                  : '勾选后创建即封榜（闭卷）：考试期间学生提交只显示「已提交」不返回结果；发布成绩后自动解封。'}
              </p>
            </div>
            <div className="sp" />
            <div className="flex items-center gap-8">
              {assignment ? <Badge tone="brand">即时生效</Badge> : <Badge tone="gray">创建后生效</Badge>}
              <Switch
                checked={assignment ? frozen : Boolean(draft.freezeActive)}
                onChange={toggleFreeze}
                label={assignment
                  ? (freezeBusy ? '处理中' : frozen ? '已封榜' : '未封榜')
                  : (draft.freezeActive ? '创建即封榜' : '创建后不封榜')}
              />
            </div>
          </div>

          {assignment && !frozen ? (
            <label className="form-field mt-8">
              <span>本次封榜截断时间</span>
              <input
                className="input"
                type="datetime-local"
                value={manualFreezeAt}
                min={toDatetimeLocal(draft.startsAt)}
                max={toDatetimeLocal(new Date().toISOString())}
                disabled={freezeBusy}
                onChange={(event) => { setManualFreezeAt(event.target.value); setManualFreezeNotice(null); }}
              />
              <p className="muted">留空即以打开开关的时刻截断；可选择考试开始后至当前时刻的任意时间。解封后再次封榜会创建新的截断点。</p>
              {manualFreezeNotice ? <p className="form-error">{manualFreezeNotice}</p> : null}
            </label>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
