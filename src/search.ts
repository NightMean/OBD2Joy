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
