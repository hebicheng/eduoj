import {
  Check,
  Code2,
  Loader2,
  Plus,
  Save,
  TriangleAlert,
  Upload,
  X, Download } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { ChangeEvent, ForwardedRef } from 'react';
import { api } from '../../shared/api';
import { Button, Badge, diffName } from '../../shared/ui';
import type { Difficulty, Problem, Testcase, TestcaseEntry } from '../../shared/types';
import { MarkdownToolbarEditor, CodeEditor, TagInput } from '../../shared/ui';
import { DEFAULT_FUNCTION_TEMPLATES } from './functionTemplates';
import { getLanguageKeys, judgerKeyToMonaco, toDisplayKey } from './utils/code';
import { useLanguageCatalog } from './hooks/useLanguageCatalog';
import { FormField } from './components/problemManageCells';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

interface SamplePair { input: string; output: string }
interface HintPair { title?: string; body: string }

interface EditForm {
  id: string;
  displayIndex: string;
  title: string;
  type: 'program' | 'function' | 'blank';
  difficulty: Difficulty;
  practiceMode: 'acm' | 'oi';
  tags: string[];
  source: string;
  statement: string;
  inputDescription: string;
  outputDescription: string;
  samples: SamplePair[];
  constraints: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  allowedLanguages: string[];
  checkerType: 'standard' | 'strict' | 'spj';
  spjCode: string;
  spjLanguage: string;
  stopOnFirstFailure: 'inherit' | 'always' | 'never';
  reportMode: 'inherit' | 'realtime' | 'batch';
  hints: HintPair[];
  functionSkeleton: string;
  functionWrapperPre: string;
  functionWrapperPost: string;
  functionLang: string;
  templates: Record<string, { skeleton: string; wrapperPre: string; wrapperPost: string }>;
  blankAnswer: string;
  blankCaseSensitive: boolean;
  blankTrimWhitespace: boolean;
  blankScore: number;
  testcaseId: string | null;
}

/** 集合语义字符串数组（顺序无关）：语言、标签等勾选型字段 */
function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((x) => set.has(x));
}

/** 表单脏比较：集合语义字段（allowedLanguages/tags）忽略顺序；
 *  其余字段 JSON 比较（samples/hints 等顺序有意义，保持敏感）。 */
function formsEqual(a: EditForm, b: EditForm): boolean {
  if (!sameStringSet(a.allowedLanguages, b.allowedLanguages)) return false;
  if (!sameStringSet(a.tags, b.tags)) return false;
  const strip = ({ allowedLanguages: _l, tags: _t, ...rest }: EditForm) => rest;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

const EMPTY_FORM: EditForm = {
  id: '',
  displayIndex: '',
  title: '',
  type: 'program',
  difficulty: 'easy',
  practiceMode: 'acm',
  tags: [],
  source: '自建',
  statement: '',
  inputDescription: '',
  outputDescription: '',
  samples: [{ input: '', output: '' }],
  constraints: '',
  timeLimitMs: 1000,
  memoryLimitMb: 256,
  allowedLanguages: [...getLanguageKeys()],
  checkerType: 'standard',
  spjCode: '',
  spjLanguage: 'cpp17',
  stopOnFirstFailure: 'inherit',
  reportMode: 'inherit',
  hints: [],
  functionSkeleton: '',
  functionWrapperPre: '',
  functionWrapperPost: '',
  functionLang: 'cpp17',
  templates: {},
  blankAnswer: '',
  blankCaseSensitive: false,
  blankTrimWhitespace: true,
  blankScore: 100,
  testcaseId: null,
};

type ProblemCreateContext = {
  kind?: 'asset' | 'context';
  sourceContextType?: 'contest' | 'homework' | 'exam' | 'course' | 'practice';
  sourceContextId?: string;
  displayIndex?: string;
  title?: string;
  practiceMode?: 'acm' | 'oi';
  score?: number;
  weight?: number;
  aliasTitle?: string;
};

export interface ProblemEditorHandle {
  save: () => Promise<void>;
}

const ProblemEditorImpl = ({
  problemId,
  active = true,
  onCancel,
  onSaved,
  toast,
  manageScope,
  createContext,
  showBottomActions = true,
  onSavingChange,
  onDirtyChange,
  onLoadError,
}: {
  problemId: string | null;
  active?: boolean;
  onCancel: () => void;
  onSaved: (id: string) => void;
  toast: ToastFn;
  manageScope?: 'teacher' | 'admin';
  createContext?: ProblemCreateContext;
  showBottomActions?: boolean;
  onSavingChange?: (saving: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** 题目加载失败（404 等）上报父级，由页面渲染统一 404 视图 */
  onLoadError?: (error: unknown) => void;
}, ref: ForwardedRef<ProblemEditorHandle>) => {
  const emptyFormForCreate = (): EditForm => ({
    ...EMPTY_FORM,
    displayIndex: createContext?.displayIndex ?? '',
    title: createContext?.title ?? '',
    practiceMode: createContext?.practiceMode ?? EMPTY_FORM.practiceMode,
    source: createContext?.kind === 'context'
      ? (createContext.sourceContextType === 'contest' ? '比赛内创建'
        : createContext.sourceContextType === 'exam' ? '考试内创建'
          : createContext.sourceContextType === 'homework' ? '作业内创建' : '活动内创建')
      : EMPTY_FORM.source,
    samples: [{ input: '', output: '' }],
    allowedLanguages: [...getLanguageKeys()],
    hints: [],
    templates: {},
  });
  // 语言目录来自后端 GET /api/languages，接口返回后自动重渲染下拉/勾选项
  const languages = useLanguageCatalog();
  const [form, setForm] = useState<EditForm>(() => emptyFormForCreate());
  // 已保存的表单快照：form 与之比较得到 dirty（仅编辑态存在；新建态为 null）
  const [savedForm, setSavedForm] = useState<EditForm | null>(null);
  const [testcase, setTestcase] = useState<Testcase | null>(null);
  /** 已保存的测试点条目基准（与当前 tcEntries 比较，驱动测试点相关 dirty） */
  const [tcSavedEntries, setTcSavedEntries] = useState<Partial<TestcaseEntry>[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tcEntries, setTcEntries] = useState<Partial<TestcaseEntry>[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [spjTestState, setSpjTestState] = useState<'idle' | 'loading'>('idle');
  const [spjTestResult, setSpjTestResult] = useState<{ verdict: string; compileOutput: string } | null>(null);
  const isEditingExisting = Boolean(problemId);
  const lockPracticeMode = isEditingExisting || createContext?.sourceContextType === 'contest' || createContext?.sourceContextType === 'practice';
  // 表单 dirty：与已保存快照比较（仅编辑态存在）；testcaseId 等字段变化也计入，提示用户保存后才会写回后端
  const formDirty = Boolean(isEditingExisting && savedForm && !formsEqual(form, savedForm));
  // 测试点 dirty：样例勾选/分值/条目修改计入（tcEntries 不在 form 里，需单独比较）
  const tcDirty = Boolean(isEditingExisting && tcSavedEntries && JSON.stringify(tcEntries) !== JSON.stringify(tcSavedEntries));
  const dirty = formDirty || tcDirty;

  useEffect(() => {
    onSavingChange?.(saving);
  }, [onSavingChange, saving]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [onDirtyChange, dirty]);

  useEffect(() => {
    if (!active) return;
    setSpjTestState('idle');
    setSpjTestResult(null);
    if (problemId) {
      api.getProblem(problemId).then((p) => {
        const allowed = p.allowedLanguages?.length ? [...p.allowedLanguages] : [...getLanguageKeys()];
        const templates = normalizeTemplates(p.functionTemplates, allowed);
        const defaultLang = pickDefaultLang(templates, allowed[0] ?? 'cpp17');
        const current = templates[defaultLang] ?? { skeleton: '', wrapperPre: '', wrapperPost: '' };
        const nextForm: EditForm = {
          id: p.id,
          displayIndex: p.displayIndex ?? '',
          title: p.title ?? '',
          type: p.type as 'program' | 'function' | 'blank',
          difficulty: p.difficulty,
          practiceMode: ((p.practiceMode as string) === 'ioi' ? 'oi' : p.practiceMode as 'acm' | 'oi') || 'acm',
          tags: p.tags ?? [],
          source: p.source ?? '自建',
          statement: p.statement ?? '',
          inputDescription: p.inputDescription ?? '',
          outputDescription: p.outputDescription ?? '',
          samples: (p.samples && p.samples.length > 0)
            ? p.samples.map((s: Record<string, string>) => ({ input: s.input ?? '', output: s.output ?? '' }))
            : (p.sampleInput || p.sampleOutput)
              ? [{ input: p.sampleInput ?? '', output: p.sampleOutput ?? '' }]
              : [{ input: '', output: '' }],
          constraints: p.constraints ?? '',
          timeLimitMs: p.timeLimitMs ?? 1000,
          allowedLanguages: allowed,
          hints: (p.hints ?? []).map((h: Record<string, string>) => ({ title: h.title, body: h.body ?? '' })),
          memoryLimitMb: p.memoryLimitMb ?? 256,
          checkerType: (p.checkerType as 'standard' | 'strict' | 'spj') || 'standard',
          spjCode: (p.spjCode as string) ?? '',
          spjLanguage: (p.spjLanguage as string) || 'cpp17',
          stopOnFirstFailure: (p.stopOnFirstFailure as 'inherit' | 'always' | 'never') || 'inherit',
          reportMode: (p.reportMode as 'inherit' | 'realtime' | 'batch') || 'inherit',
          functionSkeleton: current.skeleton,
          functionWrapperPre: current.wrapperPre,
          functionWrapperPost: current.wrapperPost,
          functionLang: defaultLang,
          templates,
          blankAnswer: (p.blankConfig as Record<string, unknown>)?.answer as string ?? '',
          blankCaseSensitive: Boolean((p.blankConfig as Record<string, unknown>)?.caseSensitive),
          blankTrimWhitespace: (p.blankConfig as Record<string, unknown>)?.trimWhitespace !== false,
          blankScore: p.blankScore ?? 100,
          testcaseId: p.testcaseId ?? null,
        };
        setForm(nextForm);
        setSavedForm(structuredClone(nextForm));
        if (createContext?.sourceContextType === 'contest' && createContext.sourceContextId && !nextForm.displayIndex) {
          api.getContestManage(createContext.sourceContextId).then((contest) => {
            const ref = contest.problems.find((item) => item.problemId === p.id);
            if (ref?.label) {
              const patch = (current: EditForm) => current.id === p.id ? { ...current, displayIndex: ref.label } : current;
              setForm(patch);
              setSavedForm((prev) => (prev ? patch(prev) : prev));
            }
          }).catch(() => {});
        }
        // 作业/考试：从活动题目列表补题号（与比赛对称；活动复制题的 displayIndex 为空）
        if ((createContext?.sourceContextType === 'homework' || createContext?.sourceContextType === 'exam')
            && createContext.sourceContextId && !nextForm.displayIndex) {
          api.listAssignmentProblems(createContext.sourceContextId).then((list) => {
            const ref = list.find((item) => item.problemId === p.id);
            if (ref?.label) {
              const patch = (current: EditForm) => current.id === p.id ? { ...current, displayIndex: ref.label } : current;
              setForm(patch);
              setSavedForm((prev) => (prev ? patch(prev) : prev));
            }
          }).catch(() => {});
        }
        // 练习：从练习题单补题号（与比赛/作业对称）
        if (createContext?.sourceContextType === 'practice' && createContext.sourceContextId && !nextForm.displayIndex) {
          api.getPractice(createContext.sourceContextId).then((practice) => {
            const ref = practice.problems?.find((item) => item.problemId === p.id);
            if (ref?.label) {
              const patch = (current: EditForm) => current.id === p.id ? { ...current, displayIndex: ref.label } : current;
              setForm(patch);
              setSavedForm((prev) => (prev ? patch(prev) : prev));
            }
          }).catch(() => {});
        }
        if (p.testcaseId) {
          api.getTestcase(p.testcaseId).then((tc) => {
            setTestcase(tc);
            setTcEntries(tc.entries.map((e) => ({ ...e })));
            setTcSavedEntries(tc.entries.map((e) => ({ ...e })));
          }).catch(() => { setTestcase(null); setTcEntries([]); setTcSavedEntries(null); });
        } else {
          setTestcase(null);
          setTcEntries([]);
          setTcSavedEntries(null);
        }
      }).catch((e) => {
        // 题目不存在/无权限等：上报父级渲染统一 404 视图（此前未捕获 rejection）
        onLoadError?.(e);
      });
    } else {
      setForm(emptyFormForCreate());
      setSavedForm(null);
      setTestcase(null);
      setTcEntries([]);
      setTcSavedEntries(null);
    }
  }, [active, createContext?.displayIndex, createContext?.practiceMode, createContext?.sourceContextId, createContext?.sourceContextType, createContext?.title, problemId]);

  const uploadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const tc = await api.uploadTestcase(file);
      setForm((f) => ({ ...f, testcaseId: tc.id }));
      setTestcase(tc);
      setTcEntries(tc.entries.map((e) => ({ ...e })));
      setTcSavedEntries(tc.entries.map((e) => ({ ...e })));
      toast('success', `已上传测试数据：${tc.caseCount} 个测试点`);
    } catch (e) {
      toast('error', `上传失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const testSpj = async () => {
    if (!form.id) {
      toast('error', '请先保存题目（创建后题目才有 ID，才能编译测试）');
      return;
    }
    setSpjTestState('loading');
    setSpjTestResult(null);
    try {
      const r = await api.testSpjCompile(form.id, {
        source: form.spjCode ?? '',
        language: form.spjLanguage || 'cpp17',
      });
      setSpjTestResult({ verdict: r.verdict, compileOutput: r.compileOutput });
      toast('success', '编译测试完成');
    } catch (e) {
      toast('error', `编译测试失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSpjTestState('idle');
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      if (testcase && tcEntries.length > 0) {
        await api.updateTestcaseConfig(testcase.id, {
          entries: tcEntries.map((e) => ({
            index: e.index!,
            isSample: e.isSample,
            score: e.score,
          })),
        });
      }

      const tags = form.tags;
      const payload: Record<string, unknown> = {
        displayIndex: form.displayIndex.trim(),
        title: form.title.trim() || '未命名题目',
        difficulty: form.difficulty,
        type: form.type,
        practiceMode: form.practiceMode,
        statement: form.statement,
        inputDescription: form.inputDescription,
        outputDescription: form.outputDescription,
        samples: form.samples.filter((s) => s.input || s.output),
        constraints: form.constraints,
        timeLimitMs: Number(form.timeLimitMs) || 1000,
        memoryLimitMb: Number(form.memoryLimitMb) || 256,
        allowedLanguages: form.allowedLanguages,
        checkerType: form.checkerType,
        stopOnFirstFailure: form.stopOnFirstFailure,
        reportMode: form.reportMode,
        spjCode: form.checkerType === 'spj' ? form.spjCode : '',
        spjLanguage: form.checkerType === 'spj' ? form.spjLanguage : undefined,
        functionTemplates: form.type === 'function'
          ? buildFunctionTemplates(form)
          : undefined,
        blankConfig: form.type === 'blank'
          ? { answer: form.blankAnswer, caseSensitive: form.blankCaseSensitive, trimWhitespace: form.blankTrimWhitespace }
          : undefined,
        blankScore: form.type === 'blank' ? form.blankScore : undefined,
        hints: form.hints.filter((h) => h.body?.trim()),
        tags,
        source: form.source,
        testcaseId: form.testcaseId,
      };
      let id = problemId;
      if (!id) {
        if (createContext?.kind === 'context' && (createContext.sourceContextType === 'homework' || createContext.sourceContextType === 'exam') && createContext.sourceContextId) {
          // 作业/考试内新建（复用活动引擎，对齐比赛 createContestProblem）
          const problemIdCreated = await api.createAssignmentProblem(createContext.sourceContextId, {
            title: payload.title as string,
            type: form.type,
            difficulty: form.difficulty,
            label: form.displayIndex.trim() || createContext.displayIndex,
            aliasTitle: createContext.aliasTitle,
            weight: createContext.weight,
          });
          id = problemIdCreated;
        } else if (createContext?.kind === 'context' && createContext.sourceContextType === 'contest' && createContext.sourceContextId) {
          const savedContest = await api.createContestProblem(createContext.sourceContextId, {
            title: payload.title as string,
            type: form.type,
            difficulty: form.difficulty,
            label: form.displayIndex.trim() || createContext.displayIndex,
            aliasTitle: createContext.aliasTitle,
            weight: createContext.weight,
          });
          const createdRef = [...savedContest.problems].reverse().find((item) =>
            !form.displayIndex.trim() || item.label === form.displayIndex.trim().toUpperCase());
          const lastProblem = savedContest.problems[savedContest.problems.length - 1];
          id = createdRef?.problemId ?? lastProblem?.problemId ?? null;
          if (!id) throw new Error('比赛题创建成功但未返回题目 ID');
        } else if (createContext?.kind === 'context' && createContext.sourceContextType === 'practice' && createContext.sourceContextId) {
          const savedPractice = await api.createPracticeProblem(createContext.sourceContextId, {
            title: payload.title as string,
            type: form.type,
            difficulty: form.difficulty,
            label: form.displayIndex.trim() || createContext.displayIndex,
            aliasTitle: createContext.aliasTitle,
            weight: createContext.weight,
          });
          const createdRef = [...(savedPractice.problems ?? [])].reverse().find((item) =>
            !form.displayIndex.trim() || item.label === form.displayIndex.trim().toUpperCase());
          const lastProblem = savedPractice.problems?.[savedPractice.problems.length - 1];
          id = createdRef?.problemId ?? lastProblem?.problemId ?? null;
          if (!id) throw new Error('练习题创建成功但未返回题目 ID');
        } else {
          // 普通题库（asset）新建：一步传完整 payload（含 practiceMode/testcaseId/题面），
          // 后端 create 已支持完整字段——避免 create 壳 + update 补的两步不一致
          const created = await api.createProblem({
            ...payload,
            kind: createContext?.kind ?? 'asset',
            manageScope,
            sourceContextType: createContext?.sourceContextType,
            sourceContextId: createContext?.sourceContextId,
          });
          id = created.id;
        }
      }
      if (!id) throw new Error('题目已创建，但未找到题目 ID');
      // 编辑已有题、或比赛/作业·考试内新建（create 只建壳拿 id）需要 update 填完整内容；
      // 普通 asset 新建已一步完成，不再重复 update（否则 practiceMode 等"创建期定案"字段会撞校验）。
      const plainAssetCreate = !problemId && createContext?.kind !== 'context';
      if (!plainAssetCreate) {
        await api.updateProblem(id, payload);
      }
      if (createContext?.sourceContextType === 'contest' && createContext.sourceContextId) {
        await api.updateContestProblem(createContext.sourceContextId, id, {
          label: (form.displayIndex.trim() || createContext.displayIndex || '').toUpperCase() || undefined,
        });
      }
      if (createContext?.sourceContextType === 'practice' && createContext.sourceContextId) {
        await api.updatePracticeProblem(createContext.sourceContextId, id, {
          label: (form.displayIndex.trim() || createContext.displayIndex || '').toUpperCase() || undefined,
        });
      }
      toast('success', problemId ? '题目已更新' : '题目已创建');
      // 保存成功后更新快照，清空 dirty（含测试点条目基准）
      setSavedForm(structuredClone(form));
      setTcSavedEntries(tcEntries.map((e) => ({ ...e })));
      // 新标签提示：不在标签库（待审核）的标签将在审核通过后生效。
      // 用全量 statuses 接口判断；candidates 接口 LIMIT 20，approved 标签多于 20 个时会误报
      if (tags.length) {
        api.listTagStatuses()
          .then((statuses) => {
            const pending = tags.filter((t) => {
              const st = statuses[t];
              return st !== 'approved' && st !== 'rejected';
            });
            if (pending.length) {
              toast('info', `标签「${pending.join('、')}」将在审核通过后生效`);
            }
          })
          .catch(() => {});
      }
      onSaved(id);
    } catch (e) {
      toast('error', `保存失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  useImperativeHandle(ref, () => ({ save }), [save]);

  return (
    <>
      <div className="edit-form">
        <h4 className="edit-section-title">基本信息</h4>
        <div className="form-2col">
          <FormField label="题号">
            <input className="input mono" value={form.displayIndex}
              onChange={(e) => setForm((f) => ({ ...f, displayIndex: e.target.value }))}
              placeholder="A / 1（可不填）" />
          </FormField>
          <FormField label="题目标题">
            <input className="input" value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="两数之和" />
          </FormField>
        </div>
        <div className="form-2col">
          <FormField label="题目类型">
            <div className="segmented">
              {(['program', 'function', 'blank'] as const).map((t) => (
                <button key={t} type="button" className={form.type === t ? 'active' : ''}
                  onClick={() => setForm((f) => ({ ...f, type: t }))}>
                  {{ program: '编程题', function: '函数题', blank: '填空题' }[t]}
                </button>
              ))}
            </div>
          </FormField>
          <FormField label="难度">
            <div className="segmented">
              {(['easy', 'mid', 'hard'] as Difficulty[]).map((d) => (
                <button key={d} type="button" className={form.difficulty === d ? 'active' : ''}
                  onClick={() => setForm((f) => ({ ...f, difficulty: d }))}>
                  {diffName(d)}
                </button>
              ))}
            </div>
          </FormField>
        </div>
        <FormField label="练习赛制">
          {lockPracticeMode ? (
            <div className="segmented segmented-single">
              <button type="button" className="active" disabled>
                {{ acm: 'ACM 制（对/错二值）', oi: 'OI 制（得分制）' }[form.practiceMode]}
              </button>
            </div>
          ) : (
            <div className="segmented">
              {(['acm', 'oi'] as const).map((m) => (
                <button key={m} type="button" className={form.practiceMode === m ? 'active' : ''}
                  onClick={() => setForm((f) => ({ ...f, practiceMode: m }))}>
                  {{ acm: 'ACM 制（对/错二值）', oi: 'OI 制（得分制）' }[m]}
                </button>
              ))}
            </div>
          )}
        </FormField>
        <FormField label="标签（回车添加，支持标签库联想）">
          <TagInput
            value={form.tags}
            onChange={(tags) => setForm((f) => ({ ...f, tags }))}
            placeholder="输入标签后回车添加，如：数组、哈希表"
          />
        </FormField>
        <FormField label="来源">
          <input className="input" value={form.source}
            onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}
            placeholder="自建 / LeetCode 改编" />
        </FormField>
        <FormField label="允许的编程语言">
          <div className="flex gap-10 flex-wrap">
            {languages.map((lang) => (
              <label key={lang.key} className="switch-row" title={lang.compilerLabel}>
                <input type="checkbox" checked={form.allowedLanguages.includes(lang.key)}
                  onChange={() => setForm((f) => ({
                    ...f,
                    allowedLanguages: f.allowedLanguages.includes(lang.key)
                      ? f.allowedLanguages.filter((l) => l !== lang.key)
                      : [...f.allowedLanguages, lang.key],
                  }))} />
                <span className="switch-knob" />
                <span className="t-sm">{lang.displayName}</span>
              </label>
            ))}
          </div>
        </FormField>

        <h4 className="edit-section-title">题面</h4>
        <FormField label="题目描述（Markdown）">
          <MarkdownToolbarEditor value={form.statement}
            onChange={(v) => setForm((f) => ({ ...f, statement: v }))} toast={toast} />
        </FormField>
        <FormField label="数据范围与约束（可选，一行一条）">
          <textarea className="textarea mono" rows={3} value={form.constraints}
            onChange={(e) => setForm((f) => ({ ...f, constraints: e.target.value }))}
            placeholder={'2 ≤ n ≤ 10⁴\n1 ≤ m ≤ 1000'} />
        </FormField>
        <div className="form-field">
          <div className="flex items-center justify-between">
            <label>样例（可添加多组）</label>
            <Button className="btn-ghost btn-sm" icon={<Plus />}
              onClick={() => setForm((f) => ({ ...f, samples: [...f.samples, { input: '', output: '' }] }))}>添加样例</Button>
          </div>
          {form.samples.map((sample, i) => (
            <div key={i} className="sample-pair">
              <div className="flex items-center gap-8 mb-6">
                <span className="t-sm fw6">样例 {i + 1}</span>
                {form.samples.length > 1 ? (
                  <Button className="btn-icon btn-sm btn-ghost" icon={<X />}
                    onClick={() => setForm((f) => ({ ...f, samples: f.samples.filter((_, j) => j !== i) }))} />
                ) : null}
              </div>
              <div className="form-2col">
                <textarea className="textarea mono" rows={3} placeholder="输入" value={sample.input}
                  onChange={(e) => setForm((f) => {
                    const next = [...f.samples];
                    next[i] = { ...next[i], input: e.target.value };
                    return { ...f, samples: next };
                  })} />
                <textarea className="textarea mono" rows={3} placeholder="期望输出" value={sample.output}
                  onChange={(e) => setForm((f) => {
                    const next = [...f.samples];
                    next[i] = { ...next[i], output: e.target.value };
                    return { ...f, samples: next };
                  })} />
              </div>
            </div>
          ))}
        </div>

        <h4 className="edit-section-title">判题配置</h4>
        <div className="form-2col">
          <FormField label="时间限制 (ms)">
            <input className="input" type="number" min={100} max={30000} value={form.timeLimitMs}
              onChange={(e) => setForm((f) => ({ ...f, timeLimitMs: Number(e.target.value) }))} />
          </FormField>
          <FormField label="内存限制 (MB)">
            <input className="input" type="number" min={16} max={4096} value={form.memoryLimitMb}
              onChange={(e) => setForm((f) => ({ ...f, memoryLimitMb: Number(e.target.value) }))} />
          </FormField>
        </div>

        <FormField label="比对方式">
          <div className="segmented">
            {([
              ['standard', '标准（忽略行末空白）'],
              ['strict', '严格（逐字节比对）'],
              ['spj', 'SPJ（自定义判题程序）'],
            ] as const).map(([key, label]) => (
              <button key={key} type="button" className={form.checkerType === key ? 'active' : ''}
                onClick={() => setForm((f) => ({ ...f, checkerType: key as 'standard' | 'strict' | 'spj' }))}>
                {label}
              </button>
            ))}
          </div>
        </FormField>

        {form.checkerType === 'spj' ? (
          <div className="spj-block">
            <FormField label="SPJ 源码（C++）">
              <div className="edit-code spj-editor">
                <CodeEditor language={monacoLanguage(form.spjLanguage || 'cpp17')} value={form.spjCode}
                  onChange={(v) => setForm((f) => ({ ...f, spjCode: v }))} height={240} options={miniEditorOptions} />
              </div>
            </FormField>
            <div className="spj-test-bar">
              <Button className="btn-soft btn-sm"
                icon={spjTestState === 'loading' ? <Loader2 className="spin" /> : <Code2 />}
                disabled={spjTestState === 'loading' || !form.id} onClick={testSpj}>
                {spjTestState === 'loading' ? '编译中…' : '编译测试'}
              </Button>
              {spjTestResult && (
                <div className="spj-compile-result">
                  <SpjResultCard verdict={spjTestResult.verdict} compileOutput={spjTestResult.compileOutput} />
                </div>
              )}
            </div>
          </div>
        ) : null}

        <div className="form-2col">
          <FormField label="短路策略（遇错停止）">
            <div className="segmented">
              {([
                ['always', '始终短路'],
                ['never', '评测全部'],
                ['inherit', '跟随赛制'],
              ] as const).map(([key, label]) => (
                <button key={key} type="button" className={form.stopOnFirstFailure === key ? 'active' : ''}
                  onClick={() => setForm((f) => ({ ...f, stopOnFirstFailure: key as 'inherit' | 'always' | 'never' }))}>
                  {label}
                </button>
              ))}
            </div>
          </FormField>
          <FormField label="结果返回粒度">
            <div className="segmented">
              {([
                ['realtime', '逐点实时'],
                ['batch', '全部评完'],
                ['inherit', '跟随活动'],
              ] as const).map(([key, label]) => (
                <button key={key} type="button" className={form.reportMode === key ? 'active' : ''}
                  onClick={() => setForm((f) => ({ ...f, reportMode: key as 'inherit' | 'realtime' | 'batch' }))}>
                  {label}
                </button>
              ))}
            </div>
          </FormField>
        </div>

        <h4 className="edit-section-title">分级提示（可选，Markdown）</h4>
        {form.hints.map((hint, i) => (
          <div key={i} className="sample-pair">
            <div className="flex items-center gap-8 mb-6">
              <span className="t-sm fw6">提示 {i + 1}</span>
              <Button className="btn-icon btn-sm btn-ghost" icon={<X />}
                onClick={() => setForm((f) => ({ ...f, hints: f.hints.filter((_, j) => j !== i) }))} />
            </div>
            <MarkdownToolbarEditor value={hint.body}
              onChange={(v) => setForm((f) => {
                const next = [...f.hints];
                next[i] = { ...next[i], body: v };
                return { ...f, hints: next };
              })} toast={toast} />
          </div>
        ))}
        <Button className="btn-ghost btn-sm mt-8" icon={<Plus />}
          onClick={() => setForm((f) => ({ ...f, hints: [...f.hints, { body: '' }] }))}>添加提示</Button>

        <h4 className="edit-section-title">测试数据</h4>
        <div className="testcase-block">
          <div className="flex items-center gap-8">
            <b>测试数据包</b>
            {testcase
              ? <Badge tone="ac">已上传 · {testcase.caseCount} 个测试点 · {formatBytes(testcase.totalBytes)}</Badge>
              : <Badge tone="gray">未上传</Badge>}
          </div>
          <p className="muted mt-8">上传含成对 <code>.in</code> / <code>.out</code> 文件的 ZIP 包。</p>
          <div className="flex gap-8 mt-12">
            <label className={`btn btn-ghost btn-sm ${uploading ? 'disabled' : ''}`}>
              {uploading ? <Loader2 className="spin" /> : <Upload />}
              {uploading ? '上传中…' : testcase ? '重新上传' : '上传 ZIP'}
              <input ref={fileInputRef} type="file" accept=".zip,application/zip"
                style={{ display: 'none' }} onChange={uploadFile} disabled={uploading} />
            </label>
            {testcase ? (
              <button type="button" className="btn btn-ghost btn-sm"
                onClick={async () => {
                  try {
                    await api.downloadTestcase(testcase.id);
                    toast('success', '测试样例包已开始下载');
                  } catch (e) { toast('error', (e as Error).message); }
                }}>
                <Download />下载 ZIP
              </button>
            ) : null}
          </div>
        </div>

        {testcase && tcEntries.length > 0 ? (
          <div className="tc-entries">
            <div className="flex items-center mt-12 mb-8">
              <b className="t-sm">测试点列表（可逐条配置，随题目一同保存）</b>
            </div>
            <div className="scroll-x"><table className="table tc-table problem-table">
              <thead>
                <tr>
                  <th style={{ width: 50 }}>#</th>
                  <th>输入文件</th>
                  <th>输出文件</th>
                  <th style={{ width: 80 }}>
                    <button type="button" className="t-sm fw6"
                      style={{ cursor: 'pointer', color: 'var(--brand-ink)' }}
                      onClick={() => {
                        const allOn = tcEntries.every((e) => e.isSample);
                        setTcEntries(tcEntries.map((e) => ({ ...e, isSample: !allOn })));
                      }}>
                      样例 {tcEntries.every((e) => e.isSample) ? '▾' : '▸'}
                    </button>
                  </th>
                  <th style={{ width: 100 }}>分值</th>
                </tr>
              </thead>
              <tbody>
                {tcEntries.map((entry, i) => (
                  <tr key={entry.index}>
                    <td className="mono muted">{entry.index}</td>
                    <td className="mono t-sm">{entry.inputFile}</td>
                    <td className="mono t-sm">{entry.outputFile}</td>
                    <td>
                      <label className="switch-row">
                        <input type="checkbox" checked={entry.isSample ?? false}
                          onChange={() => setTcEntries((prev) =>
                            prev.map((e, j) => (j === i ? { ...e, isSample: !e.isSample } : e)))} />
                        <span className="switch-knob" />
                      </label>
                    </td>
                    <td>
                      <input className="input t-sm score-input" type="number" min={0} max={100}
                        value={entry.score ?? ''} placeholder="等分"
                        onChange={(event) => setTcEntries((prev) =>
                          prev.map((entry, j) =>
                            j === i ? { ...entry, score: event.target.value ? Number(event.target.value) : undefined } : entry))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        ) : null}

        {form.type === 'function' ? (() => {
          const templateLangs = form.allowedLanguages.filter(
            (l) => languages.some((lang) => lang.key === l));
          return (
            <>
              <h4 className="edit-section-title">函数题模板</h4>
              <FormField label="模板语言" detail="仅显示题目勾选的编程语言">
                <div className="segmented">
                  {templateLangs.map((l) => {
                    const isCurrent = form.functionLang === l;
                    const sk = isCurrent ? form.functionSkeleton : (form.templates[l]?.skeleton ?? '');
                    const pre = isCurrent ? form.functionWrapperPre : (form.templates[l]?.wrapperPre ?? '');
                    const post = isCurrent ? form.functionWrapperPost : (form.templates[l]?.wrapperPost ?? '');
                    const filled = hasContent(sk, pre, post);
                    return (
                      <button key={l} type="button" className={isCurrent ? 'active' : ''}
                        onClick={() => setForm((f) => {
                          const updated = { ...f.templates };
                          updated[f.functionLang] = {
                            skeleton: f.functionSkeleton,
                            wrapperPre: f.functionWrapperPre,
                            wrapperPost: f.functionWrapperPost,
                          };
                          const next = updated[l] ?? { skeleton: '', wrapperPre: '', wrapperPost: '' };
                          return {
                            ...f,
                            templates: updated,
                            functionLang: l,
                            functionSkeleton: next.skeleton,
                            functionWrapperPre: next.wrapperPre,
                            functionWrapperPost: next.wrapperPost,
                          };
                        })}>
                        {toDisplayKey(l)}
                        {filled ? <i className="dot-filled" title="已配置" /> : null}
                      </button>
                    );
                  })}
                </div>
              </FormField>
              {templateLangs.length > 0 ? (
                <>
                  <div className={`tpl-hint ${form.templates[form.functionLang]?.skeleton ? '' : 'muted'}`}>
                    评测拼接顺序：<code>前置</code> + <code>用户代码（中间骨架）</code> + <code>后置</code>
                    <span className="sp" />
                    <button type="button" className="btn btn-ghost btn-sm"
                      onClick={() => {
                        const def = DEFAULT_FUNCTION_TEMPLATES[form.functionLang];
                        if (def) setForm((f) => ({ ...f, functionSkeleton: def.skeleton, functionWrapperPre: def.wrapperPre, functionWrapperPost: def.wrapperPost }));
                      }}>填充默认模板</button>
                  </div>
                  <FormField label="用户可见骨架（skeleton）" detail="编辑器初始内容，函数签名 + TODO">
                    <div className="edit-code">
                      <CodeEditor language={monacoLanguage(form.functionLang)} value={form.functionSkeleton}
                        onChange={(v) => setForm((f) => ({ ...f, functionSkeleton: v }))} height={140} options={miniEditorOptions} />
                    </div>
                  </FormField>
                  <FormField label="前置拼接（wrapperPre）" detail="拼在用户代码前：头文件、import、类声明头">
                    <div className="edit-code">
                      <CodeEditor language={monacoLanguage(form.functionLang)} value={form.functionWrapperPre}
                        onChange={(v) => setForm((f) => ({ ...f, functionWrapperPre: v }))} height={140} options={miniEditorOptions} />
                    </div>
                  </FormField>
                  <FormField label="后置拼接（wrapperPost）" detail="拼在用户代码后：main 函数、类声明尾">
                    <div className="edit-code">
                      <CodeEditor language={monacoLanguage(form.functionLang)} value={form.functionWrapperPost}
                        onChange={(v) => setForm((f) => ({ ...f, functionWrapperPost: v }))} height={140} options={miniEditorOptions} />
                    </div>
                  </FormField>
                </>
              ) : (
                <p className="t-sm muted">请先勾选至少一种编程语言，然后才能配置函数模板。</p>
              )}
            </>
          );
        })() : null}

        {form.type === 'blank' ? (
          <>
            <h4 className="edit-section-title">填空题配置</h4>
            <FormField label="参考答案">
              <textarea className="textarea mono" rows={3} value={form.blankAnswer}
                onChange={(e) => setForm((f) => ({ ...f, blankAnswer: e.target.value }))}
                placeholder="提交时服务端直接比对此答案" />
            </FormField>
            <FormField label="填空题满分" detail="答对时获得的分数，必填，最小 1">
              <input className="input t-sm score-input" type="number" min={1} max={9999} required
                value={form.blankScore}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  const v = Number.isFinite(n) && n > 0 ? Math.min(9999, Math.round(n)) : 100;
                  setForm((f) => ({ ...f, blankScore: v }));
                }} />
            </FormField>
            <div className="form-2col">
              <FormField label="区分大小写">
                <label className="switch-row">
                  <input type="checkbox" checked={form.blankCaseSensitive}
                    onChange={(e) => setForm((f) => ({ ...f, blankCaseSensitive: e.target.checked }))} />
                  <span className="switch-knob" />
                  <span className="t-sm muted">{form.blankCaseSensitive ? '区分' : '不区分'}</span>
                </label>
              </FormField>
              <FormField label="比较前去首尾空白">
                <label className="switch-row">
                  <input type="checkbox" checked={form.blankTrimWhitespace}
                    onChange={(e) => setForm((f) => ({ ...f, blankTrimWhitespace: e.target.checked }))} />
                  <span className="switch-knob" />
                  <span className="t-sm muted">{form.blankTrimWhitespace ? '去除' : '保留'}</span>
                </label>
              </FormField>
            </div>
          </>
        ) : null}

      </div>
      {showBottomActions ? (
        <div className="problem-editor-actions">
          <Button className="btn-ghost" onClick={onCancel}>取消</Button>
          <Button
            className="btn-primary"
            icon={saving ? <Loader2 className="spin" /> : <Save />}
            disabled={saving}
            onClick={save}
          >
            {saving ? '保存中…' : '保存'}
          </Button>
        </div>
      ) : null}
    </>
  );
};

export const ProblemEditor = forwardRef(ProblemEditorImpl);

function SpjResultCard({ verdict, compileOutput }: { verdict: string; compileOutput: string }) {
  if (verdict === 'OK') {
    return (
      <div className="spj-ok-card mb-0">
        <div className="spj-ok-head">
          <Check style={{ width: 16, height: 16, color: 'var(--ac)' }} />
          <b>编译成功</b>
          <span className="muted t-xs">SPJ 源码可以通过编译</span>
        </div>
      </div>
    );
  }
  if (verdict === 'CE') {
    return (
      <div className="ce-error-card mb-0">
        <div className="ce-error-head">
          <TriangleAlert style={{ width: 16, height: 16, color: 'var(--wa)' }} />
          <b>编译失败</b>
          <span className="muted t-xs">SPJ 代码未通过编译</span>
        </div>
        <pre className="ce-error-body">{compileOutput}</pre>
      </div>
    );
  }
  return (
    <div className="verdict bad mb-0">
      <TriangleAlert />
      <span className="big">判题服务异常</span>
      <span className="sub">{compileOutput || '请稍后重试或联系管理员'}</span>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

const normalizeTemplates = (
  raw: Problem['functionTemplates'],
  allowed: string[],
): Record<string, { skeleton: string; wrapperPre: string; wrapperPost: string }> => {
  const out: Record<string, { skeleton: string; wrapperPre: string; wrapperPost: string }> = {};
  if (!raw) return out;
  for (const [lang, t] of Object.entries(raw)) {
    if (!allowed.includes(lang)) continue;
    out[lang] = {
      skeleton: t.skeleton ?? '',
      wrapperPre: t.wrapperPre ?? '',
      wrapperPost: t.wrapperPost ?? t.wrapper ?? '',
    };
  }
  return out;
};

const pickDefaultLang = (
  templates: Record<string, { skeleton: string; wrapperPre: string; wrapperPost: string }>,
  fallback: string,
): string => {
  const withContent = Object.entries(templates)
    .filter(([, v]) => v.skeleton.trim() || v.wrapperPre.trim() || v.wrapperPost.trim());
  return withContent.length > 0 ? withContent[0][0] : fallback;
};

const monacoLanguage = (judgerKey: string): string => judgerKeyToMonaco(judgerKey);

const miniEditorOptions = {
  minimap: { enabled: false },
  lineNumbers: 'on' as const,
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 4,
  fontSize: 13,
  renderLineHighlight: 'none' as const,
  padding: { top: 10, bottom: 10 },
  overviewRulerLanes: 0,
  scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
};

const hasContent = (sk: string, pre: string, post: string): boolean =>
  sk.trim() !== '' || pre.trim() !== '' || post.trim() !== '';

const buildFunctionTemplates = (
  f: EditForm,
): Record<string, { skeleton: string; wrapperPre: string; wrapperPost: string }> => {
  const merged = { ...f.templates };
  merged[f.functionLang] = {
    skeleton: f.functionSkeleton,
    wrapperPre: f.functionWrapperPre,
    wrapperPost: f.functionWrapperPost,
  };
  return Object.fromEntries(
    Object.entries(merged)
      .filter(([lang]) => f.allowedLanguages.includes(lang))
      .filter(([, v]) => hasContent(v.skeleton, v.wrapperPre, v.wrapperPost)),
  );
}
