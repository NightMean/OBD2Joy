import { findWords } from "../search";

/** Text with each search word marked. */
export function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return text;
  const parts = [];
  let end = 0;
  for (const [from, to] of findWords(text, words)) {
    parts.push(text.slice(end, from), <mark key={from}>{text.slice(from, to)}</mark>);
    end = to;
  }
  return <>{parts}{text.slice(end)}</>;
}
