import { Calendar, GraduationCap, ListChecks, Timer, Trophy, Users } from 'lucide-react';
import { Card, CardHeader, RichText } from '../../../../shared/ui';
import type { Contest } from '../../../../shared/types';
import { formatContestPeriod } from '../../utils/contest';

const FORMAT_RULES: Record<string, { name: string; rules: string[] }> = {
  ACM: {
    name: 'ACM-ICPC',
    rules: [
      '解题数多者排名靠前；解题数相同时总罚时少者靠前',
      '未通过题目的提交不计入罚时',
      '比赛期间可实时查看排名，封榜后提交结果暂不公开',
    ],
  },
  OI: {
    name: 'OI',
    rules: [
      '按题得分加权求和，总分高者排名靠前',
      '每题可得部分分，按测试点独立计分',
      '每次提交独立评测，支持部分分',
    ],
  },
};

const RESULT_VISIBILITY_LABEL: Record<string, string> = {
  full: '完整结果', cases: '详细结果', summary: '汇总结果', submitted: '仅显示已提交',
};

function formatFreezeAt(endAt: string, minutes: number) {
  const value = new Date(new Date(endAt).getTime() - minutes * 60_000);
  return Number.isNaN(value.getTime()) ? null : value.toLocaleString('zh-CN', { hour12: false });
}

function Detail({ icon, label, value }: { icon: React.ReactNode; label: string; value: string | number }) {
  return (
    <div className="contest-info-row">
      <span className="contest-info-label">{icon}{label}</span>
      <span className="contest-info-value">{value}</span>
    </div>
  );
}

export function OverviewTab({ contest, action }: { contest: Contest; action?: React.ReactNode }) {
  const format = FORMAT_RULES[contest.format] ?? { name: contest.format, rules: [] };
  const competitive = contest.competitive;
  const freeze = competitive?.freeze;
  const rules = [...format.rules];
  if (contest.format === 'ACM') {
    rules.push(`每次错误提交在 AC 后计 +${competitive?.penaltyMinutes ?? 20} 分钟罚时`);
    if (competitive?.ceCountsPenalty) rules.push('编译错误计入罚时');
  } else {
    rules.push((competitive?.oiScoring ?? 'best_total') === 'last_submission'
      ? '单题成绩按最后一次提交计算'
      : '单题成绩取历史最高分');
  }
  rules.push(`提交反馈：${competitive?.judgeReportMode === 'batch' ? '批量返回' : '实时返回'}`);
  rules.push(`结果可见性：${RESULT_VISIBILITY_LABEL[competitive?.resultVisibility ?? 'cases'] ?? '详细结果'}`);
  if (contest.frozen) {
    rules.push(freeze?.hideOwnResult ? '当前已封榜；本人封榜期新提交仅显示“已提交”' : '当前已封榜；榜单与封榜期公开提交记录暂不更新');
  } else if (freeze?.enabled) {
    const freezeAt = formatFreezeAt(contest.endAt, freeze.freezeMinutes);
    rules.push(`赛末自动封榜：${freezeAt ?? `${freeze.freezeMinutes} 分钟前`}`);
    if (freeze.hideOwnResult) rules.push('封榜后本人新提交仅显示“已提交”');
  }

  return (
    <div className="board-layout">
      <div className="flex col gap-16">
        <Card>
          <CardHeader title="比赛介绍" icon={<Trophy style={{ color: 'var(--brand)' }} />} />
          <div className="card-bd"><RichText text={contest.description} className="overview-desc" /></div>
        </Card>
        {rules.length ? (
          <Card>
            <CardHeader title={`${format.name} 赛制规则`} icon={<ListChecks style={{ color: 'var(--brand)' }} />} />
            <div className="card-bd"><ol className="rule-list">{rules.map((rule, index) => <li key={`${index}-${rule}`}>{rule}</li>)}</ol></div>
          </Card>
        ) : null}
      </div>
      <div className="flex col gap-16">
        {action ? <div>{action}</div> : null}
        <Card className="card-pad">
          <div className="sec-h">比赛信息</div>
          <div className="contest-info-list">
            <Detail icon={<Calendar />} label="比赛时间" value={formatContestPeriod(contest.startAt, contest.endAt)} />
            <Detail icon={<Timer />} label="赛制" value={format.name} />
            <Detail icon={<Users />} label="参赛人数" value={contest.participants} />
            <Detail icon={<Trophy />} label="可见性" value={contest.visibility === 'password' ? '口令赛' : contest.visibility === 'private' ? '私有赛' : '公开赛'} />
            {contest.examMode ? <Detail icon={<GraduationCap />} label="考试模式" value="启用" /> : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
