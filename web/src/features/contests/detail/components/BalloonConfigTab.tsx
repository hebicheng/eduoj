import { RequestFailure } from '../../../../shared/components/RequestFailure';
import { useListRequest } from '../../../../shared/hooks/useListRequest';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { Check, Palette, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../../shared/api';
import { Button, EmptyState, Switch } from '../../../../shared/ui';
import { BalloonIcon } from '../../components/BalloonIcon';
import { normalizeProblemIdLike } from '../../../../shared/lib/problemIdentity';
import type { Contest, ContestProblemListItem } from '../../../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 常用且辨识度高的气球色板（ACM 传统色，共 20 色） */
export const BALLOON_PRESET_COLORS = [
  '#1F77B4', // 蓝
  '#FF7F0E', // 橙
  '#2CA02C', // 绿
  '#D62728', // 红
  '#9467BD', // 紫
  '#8C564B', // 棕
  '#E377C2', // 粉
  '#7F7F7F', // 灰
  '#BCBD22', // 黄绿
  '#17BECF', // 青
  '#003F5C', // 深蓝
  '#FFA600', // 金黄
  '#006400', // 深绿
  '#C2185B', // 品红
  '#009E73', // 湖蓝
  '#3F51B5', // 靛蓝
  '#E41A1C', // 猩红
  '#FF69B4', // 草莓红
  '#A65628', // 土黄
  '#264653', // 黑蓝
];

export function BalloonConfigTab({ contest, problems, toast, onSaved }: {
  contest: Contest;
  problems: ContestProblemListItem[];
  toast: ToastFn;
  onSaved?: () => void;
}) {
  const [colors, setColors] = useState<Record<string, string>>({});
  const [showOnBoard, setShowOnBoard] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);
  const request = useListRequest();
  const loading = request.loading;
  // 已保存基准（接口拉取/保存成功后更新，驱动 dirty）
  const [saved, setSaved] = useState<{ colors: Record<string, string>; showOnBoard: boolean } | null>(null);

  const dirty = saved != null && (showOnBoard !== saved.showOnBoard || !colorsEqual(colors, saved.colors));

  useEffect(() => {
    request.run(() => api.getContestBalloonConfig(contest.id), config => {
      setColors(config.colors ?? {});
      setShowOnBoard(config.showOnBoard ?? true);
      setSaved({ colors: config.colors ?? {}, showOnBoard: config.showOnBoard ?? true });
    });
  }, [contest.id, request.run]);

  if (request.failed) return <RequestFailure resource="气球配置" error={request.error} retry={request.retry} />;

  const setColor = (problemId: string, color: string | null) => {
    setColors((prev) => {
      const next = { ...prev };
      if (color === null) delete next[problemId];
      else next[problemId] = color;
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const savedConfig = await api.updateContestBalloonConfig(contest.id, { colors, showOnBoard });
      setSaved({ colors: savedConfig.colors ?? {}, showOnBoard: savedConfig.showOnBoard ?? true });
      toast('success', '气球配置已保存');
      onSaved?.();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between wrap gap-8 ballooncfg-toolbar">
        <div className="flex items-center gap-8">
          <span className="muted t-sm">为每道题绑定气球颜色；保存后同时用于发气球列表与榜单题头。</span>
        </div>
        <div className="flex items-center gap-8">
          <label className="flex items-center gap-6 t-sm" style={{ cursor: 'pointer', userSelect: 'none' }}>
            <Switch checked={showOnBoard} onChange={setShowOnBoard} />
            榜单题头显示气球
          </label>
          <Button className="btn-primary btn-sm" disabled={saving || loading || !dirty} onClick={() => void save()}>
            <Save style={{ width: 14, height: 14 }} />{saving ? '保存中' : dirty ? '保存配置' : '已保存'}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="card-pad"><Skeleton layout="table" label="正在加载气球配置" /></div>
      ) : problems.length === 0 ? (
        <div className="card-pad"><EmptyState title="暂无题目" detail="请先在比赛管理中配置题目。" icon={<Palette />} /></div>
      ) : (
        <div className="scroll-x">
          <table className="table balloon-config-table">
            <thead>
              <tr>
                <th style={{ width: 70 }}>题号</th>
                <th className="lft" style={{ minWidth: 180 }}>题目</th>
                <th className="lft">气球颜色</th>
              </tr>
            </thead>
            <tbody>
              {problems.map((problem) => {
                const label = problem.label;
                const problemId = normalizeProblemIdLike(problem.problemId);
                const color = colors[problemId] || null;
                return (
                  <tr key={problem.problemId || label}>
                    <td>
                      <span className="flex items-center gap-6">
                        {color
                          ? <BalloonIcon color={color} size={13} title={color} />
                          : <span className="balloon-empty-dot" title="未配置颜色" />}
                        <b>{label}</b>
                      </span>
                    </td>
                    <td className="lft">{problem.title || problem.aliasTitle || '—'}</td>
                    <td>
                      <div className="flex items-center gap-6 wrap">
                        {BALLOON_PRESET_COLORS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`balloon-swatch ${color === preset ? 'active' : ''}`}
                            style={{ background: preset }}
                            title={preset}
                            onClick={() => setColor(problemId, color === preset ? null : preset)}
                          />
                        ))}
                        <button
                          type="button"
                          className={`balloon-swatch none ${color === null ? 'active' : ''}`}
                          title="不配置颜色"
                          onClick={() => setColor(problemId, null)}
                        >
                          <X style={{ width: 10, height: 10 }} />
                        </button>
                        {color ? (
                          <span className="flex items-center gap-4">
                            <Check style={{ width: 13, height: 13, color: 'var(--ac)' }} />
                            <span className="mono t-xs">{color.toUpperCase()}</span>
                          </span>
                        ) : (
                          <span className="muted t-xs">未配置</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** 深度比较颜色映射（忽略 key 顺序）：同 key 同值即相等。 */
function colorsEqual(a: Record<string, string>, b: Record<string, string>) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => b[key] === a[key]);
}
