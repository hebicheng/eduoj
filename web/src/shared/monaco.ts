import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/java/java.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution.js';

// OJ 代码编辑器只用 cpp/java/python/go（basic-languages，靠基础 editor.worker 做语法高亮），
// 不需要 ts/css/html/json 等语言 worker。只保留基础 worker，避免打包出数 MB 的冗余 worker 文件。
(self as unknown as {
  MonacoEnvironment: {
    getWorker: (_moduleId: string, _label: string) => Worker;
  };
}).MonacoEnvironment = {
  getWorker(_moduleId, _label) {
    return new editorWorker();
  },
};

loader.config({ monaco });

// 动态导入这个入口时，本地语言和 worker 已在编辑器挂载前配置好。
export { default as Editor } from '@monaco-editor/react';
