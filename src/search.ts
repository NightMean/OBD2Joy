function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function searchTerms(query: string) {
  const terms = normalize(query).split(" ");
  return (text: string) => {
    const searchable = normalize(text);
    return terms.every(term => searchable.includes(term));
  };
}

/** Lower case without accents. Each character keeps its place, so that a match can be marked. */
export function fold(text: string) {
  if (/^[\0-\x7f]*$/.test(text)) return text.toLowerCase();
  return Array.from({ length: text.length }, (_, i) => text[i].normalize("NFD")[0].toLowerCase()[0]).join("");
}

/** The places of the folded words in the text. Places that touch become one. */
export function findWords(text: string, words: string[]) {
  const folded = fold(text), found: [number, number][] = [];
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) found.push([at, at + word.length]);
  }
  const merged: [number, number][] = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}
