import { LockKeyhole, SearchX } from 'lucide-react';
import { ApiError, isAccessError, isNotFoundError } from '../api/http';
import { getToken } from '../auth/token';
import { Button, EmptyState } from '../ui';
import { AppLink } from '../ui/AppLink';
import { ResourceNotFound } from './ResourceNotFound';

type FailureProps = {
  error: unknown;
  resource: string;
  retry?: () => void;
  retryLabel?: string;
  backHref?: string;
  backLabel?: string;
  loginRequired?: boolean;
};

/** 仅用于读取失败。写操作保留接口给出的业务原因，如次数限制、比赛阶段等。 */
export function RequestFailure({ error, resource, retry, retryLabel = '重试', backHref, backLabel, loginRequired }: FailureProps) {
  const denied = isAccessError(error);
  const login = denied && (error.status === 401 || loginRequired);
  const missing = isNotFoundError(error);
  if (missing && backHref) {
    return <ResourceNotFound title={`${resource}不存在`} backHref={backHref} backLabel={backLabel} />;
  }
  const title = login ? `请登录后查看${resource}` : denied ? `无权查看${resource}`
    : missing ? `${resource}不存在` : `${resource}加载失败`;
  const reason = error instanceof ApiError && error.status >= 400 && error.status < 500 ? error.message : '';
  const detail = login || missing ? undefined : denied
    ? (reason && ![title, '当前账号无权执行此操作', '无权访问该提交', '无权访问该资源', '无权查看'].includes(reason) ? reason : undefined)
    : reason || undefined;
  const canRetry = !denied && !missing && retry;
  const action = (backHref || login || canRetry) && <div className="flex gap-8 wrap">
    {login && <AppLink className="btn btn-primary btn-sm" href="/login">前往登录</AppLink>}
    {canRetry && <Button className="btn-ghost btn-sm" onClick={retry}>{retryLabel}</Button>}
    {backHref && <AppLink className="btn btn-ghost btn-sm" href={backHref}>{backLabel}</AppLink>}
  </div>;
  const state = <EmptyState title={title} detail={detail} tone="warn"
    icon={denied ? <LockKeyhole /> : missing ? <SearchX /> : undefined}
    action={action} />;
  return backHref ? <div className="card card-pad">{state}</div> : state;
}

// 匿名用户可以浏览公开列表，但详情接口对访客也返回 403。
export function SubmissionFailure({ error, retry }: Pick<FailureProps, 'error' | 'retry'>) {
  return <RequestFailure resource="提交详情" error={error} retry={retry} loginRequired={!getToken()} />;
}
