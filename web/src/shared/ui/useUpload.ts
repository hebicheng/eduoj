import { useState } from 'react';
import { api } from '../api';

/**
 * 文件上传 hook（腾讯云 COS，服务端代理上传）：
 * biz = editor（富文本图片）| course-cover（课程封面）| avatar（头像）| site-assets（站点 Logo/Favicon）
 * upload 返回上传后的图片 URL；失败返回 null 并暴露 error。
 */
export function useUpload(biz: 'editor' | 'course-cover' | 'avatar' | 'site-assets') {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File): Promise<string | null> => {
    setUploading(true);
    setError(null);
    try {
      const res = await api.uploadFile(file, biz);
      return res.url;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '上传失败，请重试');
      return null;
    } finally {
      setUploading(false);
    }
  };

  return { uploading, error, upload };
}
