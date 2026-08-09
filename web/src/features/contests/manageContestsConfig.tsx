import { BarChart3, Calendar, Clock3, Trophy } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ContestListItem } from '../../shared/types';
import {
  ContestMetaCell,
  ContestParticipationCell,
  ContestScheduleCell,
} from './components/contestManageCells';

export type ContestManageScope = 'admin' | 'super';

export interface ContestManageConfig {
  scope: ContestManageScope;
  title: string;
  subtitle: string;
  routeOwner?: 'mine';
  canCreate: boolean;
  metrics: (contests: ContestListItem[]) => Array<{ icon: ReactNode; label: string; value: number }>;
  renderMetaCell: (contest: ContestListItem) => ReactNode;
  renderParticipationCell: (contest: ContestListItem) => ReactNode;
  renderScheduleCell: (contest: ContestListItem) => ReactNode;
}

export const adminContestConfig: ContestManageConfig = {
  scope: 'admin',
  title: '我的比赛',
  subtitle: '围绕建赛、配题、发布和赛中管理，统一维护你自己的比赛资产。',
  routeOwner: 'mine',
  canCreate: true,
  metrics: (contests) => [
    { icon: <Trophy />, label: '我的比赛', value: contests.length },
    { icon: <Clock3 />, label: '未开始', value: contests.filter((contest) => contest.status === 'waiting').length },
    { icon: <BarChart3 />, label: '进行中', value: contests.filter((contest) => contest.status === 'running').length },
    { icon: <Calendar />, label: '已结束', value: contests.filter((contest) => contest.status === 'ended').length },
  ],
  renderMetaCell: (contest) => <ContestMetaCell contest={contest} />,
  renderParticipationCell: (contest) => <ContestParticipationCell contest={contest} />,
  renderScheduleCell: (contest) => <ContestScheduleCell contest={contest} />,
};

export const superContestConfig: ContestManageConfig = {
  scope: 'super',
  title: '全站比赛',
  subtitle: '从全站视角管理比赛的发布状态、赛中风险和榜单控制。',
  canCreate: false,
  metrics: (contests) => [
    { icon: <Trophy />, label: '全站比赛', value: contests.length },
    { icon: <Clock3 />, label: '未开始', value: contests.filter((contest) => contest.status === 'waiting').length },
    { icon: <BarChart3 />, label: '进行中', value: contests.filter((contest) => contest.status === 'running').length },
    { icon: <Calendar />, label: '已归档', value: contests.filter((contest) => contest.status === 'archived').length },
  ],
  renderMetaCell: (contest) => <ContestMetaCell contest={contest} />,
  renderParticipationCell: (contest) => <ContestParticipationCell contest={contest} />,
  renderScheduleCell: (contest) => <ContestScheduleCell contest={contest} />,
};
