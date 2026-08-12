import { useState } from 'react';
import { api } from '../api';

/** 上传业务目录 → 单文件大小上限（MB），与后端 CosStorageService.BIZ_MAX_BYTES 对齐 */
export const UPLOAD_MAX_MB: Record<UploadBiz, number> = {
  editor: 10,       // 富文本图片 ≤ 10MB
  'course-cover': 5, // 课程封面 ≤ 5MB
  avatar: 2,        // 头像 ≤ 2MB
  'site-assets': 1, // 站点 Logo / Favicon ≤ 1MB
};

export type UploadBiz = 'editor' | 'course-cover' | 'avatar' | 'site-assets';

/**
 * 文件上传 hook（腾讯云 COS，服务端代理上传）：
 * biz = editor（富文本图片）| course-cover（课程封面）| avatar（头像）| site-assets（站点 Logo/Favicon）
 * upload 返回上传后的图片 URL；失败返回 null 并暴露 error。
 * 前端按 biz 前置校验大小（超限直接失败并回调 onError，避免等后端报错）。
 */
export function useUpload(biz: UploadBiz, onError?: (message: string) => void) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (message: string) => {
    setError(message);
    onError?.(message);
  };

  const upload = async (file: File): Promise<string | null> => {
    const maxMb = UPLOAD_MAX_MB[biz];
    if (file.size > maxMb * 1024 * 1024) {
      fail(`图片过大，最大 ${maxMb}MB`);
      return null;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await api.uploadFile(file, biz);
      return res.url;
    } catch (e) {
      fail(e instanceof Error && e.message ? e.message : '上传失败，请重试');
      return null;
    } finally {
      setUploading(false);
    }
  };

  return { uploading, error, upload };
}
