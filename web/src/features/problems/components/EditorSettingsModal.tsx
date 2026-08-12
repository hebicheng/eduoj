import { Button, Modal, Switch } from '../../../shared/ui';
import { SelectMenu } from '../../../shared/components/SelectMenu';
import { toDisplayKey, toJudgerKey } from '../utils/code';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 编辑器设置 Modal */
export function EditorSettingsModal(props: {
  open: boolean;
  autoSave: boolean;
  vimMode: boolean;
  fontSize: number;
  language: string;
  allowedLanguages: string[];
  onChangeAutoSave: (v: boolean) => void;
  onChangeVimMode: (v: boolean) => void;
  onChangeFontSize: (v: number) => void;
  onChangeLanguage: (raw: string) => void;
  onClose: () => void;
  onSave: () => void;
  toast: ToastFn;
}) {
  const { open, autoSave, vimMode, fontSize, language, allowedLanguages,
    onChangeAutoSave, onChangeVimMode, onChangeFontSize, onChangeLanguage,
    onClose, onSave, toast } = props;
  return (
    <Modal
      title="编辑器设置"
      open={open}
      onClose={onClose}
      footer={<Button className="btn-primary" onClick={() => { onSave(); onClose(); toast('success', '编辑器设置已保存'); }}>保存设置</Button>}
    >
      <div className="grid">
        <div className="setting-row">
          <span className="lbl"><b>自动保存</b><small>每 30 秒保存当前代码到 mock 草稿。</small></span>
          <span className="ctrl"><Switch checked={autoSave} onChange={onChangeAutoSave} /></span>
        </div>
        <div className="setting-row">
          <span className="lbl"><b>Vim 模式</b><small>开启后使用类 Vim 按键绑定。</small></span>
          <span className="ctrl"><Switch checked={vimMode} onChange={onChangeVimMode} /></span>
        </div>
        <div className="field">
          <label>字号</label>
          <input className="input" type="number" min={12} max={20} value={fontSize} onChange={(event) => onChangeFontSize(Number(event.target.value) || 14)} />
        </div>
        <div className="field">
          <label>默认语言</label>
          <SelectMenu
            value={toJudgerKey(language)}
            onChange={(value) => onChangeLanguage(toDisplayKey(value))}
            options={allowedLanguages
              .map((key) => ({ value: key, label: toDisplayKey(key) || '' }))
              .filter((option) => option.label)}
          />
        </div>
      </div>
    </Modal>
  );
}
