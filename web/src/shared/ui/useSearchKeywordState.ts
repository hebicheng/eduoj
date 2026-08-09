import { useState } from 'react';

/**
 * 搜索状态双轨：inputValue 负责受控输入，keyword 负责真正查询。
 * 配合 SearchBox.live 使用，避免把“输入态”和“查询态”绑成同一个 state，
 * 导致看似有防抖、实际每次敲字都立刻请求。
 */
export function useSearchKeywordState(initialValue = '') {
  const [inputValue, setInputValue] = useState(initialValue);
  const [keyword, setKeyword] = useState(initialValue);

  const commitKeyword = (next: string) => {
    setKeyword(next.trim());
  };

  return {
    inputValue,
    keyword,
    setInputValue,
    setKeyword,
    commitKeyword,
  };
}
