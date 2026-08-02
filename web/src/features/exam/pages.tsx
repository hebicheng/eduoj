import Editor from '@monaco-editor/react';
import {
  AlignLeft,
  Award,
  BadgeCheck,
  BarChart3,
  Bell,
  Braces,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDot,
  Clock,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  Flag,
  Flame,
  GraduationCap,
  History,
  Info,
  Layers,
  Bookmark,
  BookmarkPlus,
  Lightbulb,
  List,
  ListChecks,
  Loader,
  Lock,
  Maximize2,
  Medal,
  Megaphone,
  MessageSquare,
  NotebookPen,
  Play,
  Presentation,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Signal,
  Settings2,
  ShieldAlert,
  Shuffle,
  SquareTerminal,
  Tag,
  Target,
  Terminal,
  Timer,
  TrendingUp,
  Trophy,
  Upload,
  UserPlus,
  UserRound,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Modal, RichText, Switch, verdictTone } from '../../shared/ui';
import type { Contest, Course, Homework, Problem, Submission, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

export function ExamPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [current, setCurrent] = useState(1);
  const [submitted, setSubmitted] = useState<number[]>([1, 3]);
  const [saved, setSaved] = useState<number[]>([1]);
  const [language, setLanguage] = useState('C++17');
  const [result, setResult] = useState('考试模式下可运行样例，提交后记录会封存。');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finished, setFinished] = useState(false);
  return (
    <div className="exam-shell">
      <header className="exam-top">
        <b>数据结构期末机试</b>
        <Badge tone="wa"><Clock />01:47:23</Badge>
        <div className="sp" />
        <span>已答 <b>{submitted.length}</b>/5 题</span>
        <Button className="btn-danger" icon={<Send />} disabled={finished} onClick={() => setConfirmOpen(true)}>{finished ? '已交卷' : '交卷'}</Button>
      </header>
      <aside className="exam-side">
        <h3>题目导航</h3>
        {[1, 2, 3, 4, 5].map((n) => <button key={n} className={`qcard ${current === n ? 'active' : ''}`} onClick={() => setCurrent(n)}>题目 {n}<p>{submitted.includes(n) ? '已提交' : saved.includes(n) ? '已保存' : '未提交'}</p></button>)}
        <div className="ansgrid">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={`acell ${current === n ? 'active' : ''}`} onClick={() => setCurrent(n)}>{n}</button>)}</div>
      </aside>
      <main className="exam-main">
        <section className="problem-pane" style={{ background: '#fff', color: 'var(--ink)' }}><h2>题目 {current} · 图的最短路径</h2><p className="mt-16">请实现 Dijkstra 算法，输出源点到所有节点的最短距离。</p><p className="muted mt-12">本场考试已开启防作弊监控：切屏、复制粘贴、离开全屏将被记录。</p></section>
        <section className="editor-pane"><div className="editor-toolbar"><button className="btn btn-sm btn-ghost" onClick={() => setLanguage((value) => value === 'C++17' ? 'Java 17' : value === 'Java 17' ? 'Python3' : 'C++17')}><Code2 />{language}</button><Badge tone={saved.includes(current) ? 'ac' : 'gray'}>{saved.includes(current) ? '已保存' : '未保存'}</Badge></div><pre className="fake-editor">{`#include <bits/stdc++.h>\nusing namespace std;\nint main(){\n  // exam answer ${current}\n}`}</pre><div className="result-panel">{result}</div><div className="code-actions"><Button className="btn-ghost" icon={<Play />} disabled={finished} onClick={() => { setResult(`题目 ${current} 样例运行通过，用时 35ms`); toast('info', '样例运行完成'); }}>运行</Button><Button className="btn-ghost" icon={<Save />} disabled={finished} onClick={() => { setSaved((items) => Array.from(new Set([...items, current]))); toast('success', '已保存当前题代码'); }}>保存</Button><Button className="btn-primary" icon={<Upload />} disabled={finished} onClick={() => { setSubmitted((items) => Array.from(new Set([...items, current]))); setSaved((items) => Array.from(new Set([...items, current]))); setResult(`题目 ${current} 已提交，等待最终评分`); toast('success', `题目 ${current} 已提交`); }}>提交本题</Button></div></section>
      </main>
      <Modal
        title="确认交卷"
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        footer={<><Button className="btn-ghost" onClick={() => setConfirmOpen(false)}>继续答题</Button><Button className="btn-danger" onClick={() => { setFinished(true); setConfirmOpen(false); toast('success', '已交卷，考试记录已封存'); }}>确认交卷</Button></>}
      >
        <p className="muted-2">当前已提交 {submitted.length}/5 题，交卷后不能再运行、保存或提交代码。</p>
      </Modal>
    </div>
  );
}

function BookIcon() { return <ListChecks />; }
