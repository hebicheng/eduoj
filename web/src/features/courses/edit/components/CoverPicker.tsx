import { RequestFailure } from '../../../../shared/components/RequestFailure';
import { useListRequest } from '../../../../shared/hooks/useListRequest';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { ImagePlus, Images, Loader2, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../../../../shared/api';
import { Button, Modal } from '../../../../shared/ui';
import type { ToastFn } from '../types';

interface CoverItem {
  url: string;
  uploaderId: number;
  createdAt: string;
}

/**
 * 课程封面选择器（业界实践）：
 * - 16:9 横版预览（与课程卡片封面形状一致，object-fit:cover）
 * - 本地上传（COS course-cover 目录，上传即入全站封面池）
 * - 从封面池选择（全站共享，弹窗网格缩略图）
 */
export function CoverPicker({ value, onChange, toast }: {
  value: string | null;
  onChange: (url: string | null) => void;
  toast: ToastFn;
}) {
  const [poolOpen, setPoolOpen] = useState(false);
  const [covers, setCovers] = useState<CoverItem[]>([]);
  const pool = useListRequest();
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onUploadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    // 与后端 course-cover 上限一致：≤ 5MB
    if (file.size > 5 * 1024 * 1024) {
      toast('error', '图片过大，最大 5MB');
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadCourseCover(file);
      onChange(res.url);
      toast('success', '封面已上传');
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '封面上传失败');
    } finally {
      setUploading(false);
    }
  };

  const openPool = () => {
    setPoolOpen(true);
    if (!covers.length) pool.run(() => api.listCourseCovers(), setCovers);
  };

  return (
    <div className="cover-picker">
      <div className="cover-preview">
        {value ? (
          <img src={value} alt="课程封面" loading="lazy" />
        ) : (
          <span className="cover-empty"><ImagePlus size={22} />16:9 封面</span>
        )}
      </div>
      <div className="cover-actions">
        <div className="cover-action-row">
          <Button className="btn-sm btn-primary" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 size={13} className="spin" /> : <ImagePlus size={13} />}
            {uploading ? '上传中…' : '上传封面'}
          </Button>
          <Button className="btn-sm btn-ghost" icon={<Images size={13} />} onClick={openPool}>从封面池选择</Button>
          {value ? (
            <Button className="btn-sm btn-ghost danger" icon={<Trash2 size={13} />} onClick={() => onChange(null)}>移除</Button>
          ) : null}
        </div>
        <span className="cover-hint">支持 JPG / PNG / WebP，≤ 5MB，建议 16:9</span>
      </div>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={onUploadFile} />

      <Modal
        title="从封面池选择"
        open={poolOpen}
        onClose={() => setPoolOpen(false)}
        footer={<Button className="btn-ghost" onClick={() => setPoolOpen(false)}>关闭</Button>}
      >
        {pool.failed ? <RequestFailure resource="封面池" error={pool.error} retry={pool.retry} /> : pool.loading ? (
          <Skeleton layout="cards" />
        ) : covers.length ? (
          <div className="cover-pool-grid">
            {covers.map((c) => (
              <button
                key={c.url}
                type="button"
                className={c.url === value ? 'active' : ''}
                title="选择此封面"
                onClick={() => { onChange(c.url); setPoolOpen(false); }}
              >
                <img src={c.url} alt="封面" loading="lazy" />
              </button>
            ))}
          </div>
        ) : (
          <p className="muted-2">封面池还空着，先上传一张吧。</p>
        )}
      </Modal>
    </div>
  );
}
