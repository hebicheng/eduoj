import { BarChart3, Calendar, Clock3, Trophy } from 'lucide-react';
import type { ReactNode } from 'react';

export type ContestManageScope = 'admin' | 'super';

export interface ContestManageConfig {
  scope: ContestManageScope;
  title: string;
  subtitle: string;
  routeOwner?: 'mine';
  canCreate: boolean;
  /** KPI 从后端 counts（scope 级、状态时间窗现算）取数，保证不随当前 tab/分页变化 */
  metrics: (counts: Record<string, number>) => Array<{ icon: ReactNode; label: string; value: number }>;
}

export const adminContestConfig: ContestManageConfig = {
  scope: 'admin',
  title: '我的比赛',
  subtitle: '围绕建赛、配题、发布和赛中管理，统一维护你自己的比赛资产。',
  routeOwner: 'mine',
  canCreate: true,
  metrics: (counts) => [
    { icon: <Trophy />, label: '我的比赛', value: counts.all ?? 0 },
    { icon: <Clock3 />, label: '未开始', value: counts.waiting ?? 0 },
    { icon: <BarChart3 />, label: '进行中', value: counts.running ?? 0 },
    { icon: <Calendar />, label: '已结束', value: counts.ended ?? 0 },
  ],
};

export const superContestConfig: ContestManageConfig = {
  scope: 'super',
  title: '全站比赛',
  subtitle: '从全站视角管理比赛的发布状态、赛中风险和榜单控制。',
  canCreate: false,
  metrics: (counts) => [
    { icon: <Trophy />, label: '全站比赛', value: counts.all ?? 0 },
    { icon: <Clock3 />, label: '未开始', value: counts.waiting ?? 0 },
    { icon: <BarChart3 />, label: '进行中', value: counts.running ?? 0 },
    { icon: <Calendar />, label: '已归档', value: counts.archived ?? 0 },
  ],
};
