import { ConfigProvider, DatePicker } from 'antd';
import type { DatePickerProps } from 'antd';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import zhCN from 'antd/locale/zh_CN';

dayjs.locale('zh-cn');

export interface DateTimePickerProps {
  /** ISO 字符串（与表单 draft 一致）；空串表示未选 */
  value: string;
  /** 选中后回传 ISO 字符串；清空回传空串 */
  onChange: (iso: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** 早于该时刻不可选（精确到分） */
  minDate?: Date;
  /** 晚于该时刻不可选（精确到分） */
  maxDate?: Date;
  className?: string;
}

/**
 * 日期+时间选择器（基于 Ant Design DatePicker）。
 * - showTime 用滚轮精确选择时/分（非预设步长），面板自带「此刻」可一键填当前时间
 * - 通过 ConfigProvider 把主题色对齐系统品牌靛蓝
 * - minDate/maxDate 为精确到分的绝对边界（封榜时间等场景）
 * 对表单仍保持 ISO 字符串契约不变。
 */
export function DateTimePicker({ value, onChange, placeholder, disabled, minDate, maxDate, className }: DateTimePickerProps) {
  const selected = value ? dayjs(value) : null;

  const handleChange: DatePickerProps['onChange'] = (d) => {
    onChange(d && d.isValid() ? d.toISOString() : '');
  };

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#5a5fe0',
          borderRadius: 8,
          // 对齐系统字体：Inter 栈 + 13.5px + 38px 高（与 .input 一致）
          fontFamily:
            "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
          fontSize: 13.5,
          fontSizeLG: 13.5,
          controlHeightLG: 38,
        },
      }}
    >
      <DatePicker
        value={selected}
        onChange={handleChange}
        size="large"
        showTime={{ format: 'HH:mm', showSecond: false }}
        format="YYYY-MM-DD HH:mm"
        placeholder={placeholder}
        disabled={disabled}
        minDate={minDate ? dayjs(minDate) : undefined}
        maxDate={maxDate ? dayjs(maxDate) : undefined}
        classNames={{ popup: { root: 'oj-dtp-popup' } }}
        className={['oj-dtp', className].filter(Boolean).join(' ')}
        style={{ width: '100%' }}
      />
    </ConfigProvider>
  );
}
