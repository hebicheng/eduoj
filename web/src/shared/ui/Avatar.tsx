/** 头像：有 avatarUrl 显示图片（圆形 object-fit:cover），无则回退文字头像（保留色调分级） */
function hashTone(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 5;
  return h + 1;
}

export function Avatar({
  name,
  avatarText,
  avatarUrl,
  size = '',
  className = '',
}: {
  /** 用于色调与文字兜底（realName / username / authorName） */
  name?: string;
  /** 服务端文字头像（首字） */
  avatarText?: string;
  /** 头像图片 URL（无则回退文字头像） */
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'lg' | 'xl' | 'xxl' | '' | string;
  className?: string;
}) {
  const label = avatarText || (name || '?').slice(0, 1);
  if (avatarUrl) {
    return (
      <span className={`avatar ${size} img ${className}`} title={name}>
        <img src={avatarUrl} alt={label} loading="lazy" />
      </span>
    );
  }
  return <span className={`avatar ${size} g${hashTone(name || '')} ${className}`}>{label}</span>;
}
