import type { Problem } from '../../../shared/types';

/** 题解 Markdown 文本（mock 占位，真实后端会返回官方题解） */
export function buildSolutionMarkdown(problem: Problem) {
  return `## 核心思路
把题目中的"找另一个数"转成哈希表查询。遍历数组时，设当前值为 \`x\`，需要寻找的补数就是 \`target - x\`。

- 如果补数已经在哈希表中，直接返回两个下标。
- 如果补数不存在，把当前值和下标写入哈希表。
- 写入动作必须放在查询之后，避免同一个元素被使用两次。

## 正确性说明
当遍历到位置 \`i\` 时，哈希表里保存的是所有下标小于 \`i\` 的元素。若存在答案 \`j < i\`，且 \`nums[j] + nums[i] = target\`，那么 \`nums[j]\` 一定已经被记录，因此可以被查到。

## 复杂度
- 时间复杂度：**O(n)**
- 空间复杂度：**O(n)**

\`\`\`python
seen = {}
for i, x in enumerate(nums):
    need = target - x
    if need in seen:
        return [seen[need], i]
    seen[x] = i
\`\`\`

当前题标签：${problem.tags.map((item) => `\`${item}\``).join('、')}。`;
}
