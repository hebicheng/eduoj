import { Modal } from '../../shared/ui';
import { ProblemEditor } from './ProblemEditor';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

export function ProblemEditModal({
  problemId,
  open,
  onClose,
  onSaved,
  toast,
  manageScope,
  title,
}: {
  problemId: string | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  toast: ToastFn;
  isSuperAdmin: boolean;
  manageScope?: 'teacher' | 'admin';
  title?: string;
}) {
  return (
    <Modal
      title={title ?? (problemId ? `编辑题目 · ${problemId}` : '新建题目')}
      open={open}
      onClose={onClose}
      wide
    >
      <ProblemEditor
        problemId={problemId}
        active={open}
        onCancel={onClose}
        onSaved={() => {
          onSaved();
          onClose();
        }}
        toast={toast}
        manageScope={manageScope}
      />
    </Modal>
  );
}
