/** 统一姓名显示：realName 为空（null/空白）回退 username，两者都空返回 '?' */
export function displayName(user?: { realName?: string | null; username?: string | null } | null): string {
  const name = user?.realName?.trim();
  if (name) return name;
  const uname = user?.username?.trim();
  return uname || '?';
}
