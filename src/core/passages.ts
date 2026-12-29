/** A stretch of a text: where it starts and ends. */
type Span = [start: number, end: number];

const PASSAGE = 1000;
const GAP = "\n\n[…]\n\n";
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

/** The words of a text in a form that can be compared, for any language. */
export function wordsOf(text: string): string[] {
  const plain = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");
  return (plain.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).flatMap((word) => {
    // Chinese and Japanese don't put spaces between words, so pairs of characters stand in.
    if (CJK.test(word))
      return Array.from({ length: word.length - 1 }, (_, i) => word.slice(i, i + 2));
    return word.length > 3 ? word.replace(/s$/, "") : word;
  });
}

/** Divides a text into passages, at the end of a paragraph or sentence where it can. */
export function passagesOf(text: string): Span[] {
  const spans: Span[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + PASSAGE, text.length);
    if (end < text.length) {
      const part = text.slice(start, end);
      const cuts = [["\n\n"], [". ", "。", "\n", "? ", "! "], [" "]].map((marks) =>
        Math.max(
          ...marks.map((mark) => part.lastIndexOf(mark) + mark.length * +part.includes(mark)),
        ),
      );
      end = start + (cuts.find((cut) => cut > PASSAGE / 3) ?? PASSAGE);
    }
    spans.push([start, end]);
    start = end;
  }
  return spans;
}

/** Passages that share words with the query, best first. Rare words count for more (BM25). */
export function rankPassages(text: string, query: string): Span[] {
  const wanted = new Set(wordsOf(query));
  const spans = passagesOf(text);
  const counts = spans.map(([start, end]) => {
    const count = new Map<string, number>();
    for (const word of wordsOf(text.slice(start, end)))
      if (wanted.has(word)) count.set(word, (count.get(word) ?? 0) + 1);
    return count;
  });
  const weight = new Map(
    [...wanted].map((word) => {
      const having = counts.filter((count) => count.has(word)).length;
      return [word, Math.log(1 + (spans.length - having + 0.5) / (having + 0.5))];
    }),
  );
  return spans
    .map((span, index) => {
      let score = 0;
      for (const [word, n] of counts[index]) score += (weight.get(word)! * n * 2.2) / (n + 1.2);
      return { span, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ span }) => span);
}

/**
 * Fits a long text into a limit without losing everything after the beginning: its opening, the
 * passages closest to the question if there is one, and others spread evenly over the rest.
 */
export function pickPassages(text: string, limit: number, query = ""): string {
  if (text.length <= limit) return text;
  const spans = passagesOf(text);
  const chosen = new Map<number, Span>();
  let room = limit;
  const add = (span: Span | undefined, reserve = 0) => {
    if (!span || chosen.has(span[0])) return;
    const size = span[1] - span[0] + GAP.length;
    if (size > room - reserve) return;
    chosen.set(span[0], span);
    room -= size;
  };
  add(spans[0]);
  if (query) for (const span of rankPassages(text, query)) add(span, limit * 0.3);
  const count = Math.floor(room / (PASSAGE + GAP.length));
  for (let i = 1; i <= count; i++) add(spans[Math.round((i * (spans.length - 1)) / count)]);
  let last = 0;
  return [...chosen.values()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, end]) => {
      const gap = start === last ? "" : GAP;
      last = end;
      return gap + text.slice(start, end);
    })
    .join("");
}

/** Divides room among texts: short ones get all they need, and the rest share what is left. */
export function shareRoom(lengths: number[], limit: number): number[] {
  const shares: number[] = [];
  let room = limit;
  const shortestFirst = lengths.map((length, index) => ({ length, index }));
  shortestFirst.sort((a, b) => a.length - b.length);
  shortestFirst.forEach(({ length, index }, done) => {
    shares[index] = Math.min(length, Math.floor(room / (lengths.length - done)));
    room -= shares[index];
  });
  return shares;
}

/** What a page is about, roughly: the words it uses most, and how often. */
export type Terms = [word: string, count: number][];

export function termsOf(content: string): Terms {
  const counts = new Map<string, number>();
  for (const word of wordsOf(content))
    if ((word.length > 3 || /[\u0250-\u{10ffff}]/u.test(word)) && !/^\p{N}+$/u.test(word))
      counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 100);
}

/** Below this, pages only share a site or a way of writing. Measured on 80 pages from 9 sites. */
const RELATED = 0.2;

/**
 * The pages close enough in subject, closest first. All must be in one language: words that
 * every page uses then count for nothing, so no list of them is needed for any language.
 */
export function closest<T extends { terms: Terms }>(page: { terms: Terms }, others: T[]) {
  const having = new Map<string, number>();
  for (const { terms } of [page, ...others])
    for (const [word] of terms) having.set(word, (having.get(word) ?? 0) + 1);
  const weigh = ({ terms }: { terms: Terms }) => {
    const weights = new Map(
      terms.map(([word, count]) => [
        word,
        (1 + Math.log(count)) * Math.log((others.length + 1) / having.get(word)!),
      ]),
    );
    return { weights, size: Math.hypot(...weights.values()) };
  };
  const mine = weigh(page);
  return others
    .map((other) => {
      const theirs = weigh(other);
      const shared = [...mine.weights]
        .map(([word, weight]) => [word, weight * (theirs.weights.get(word) ?? 0)] as const)
        .filter(([, product]) => product > 0)
        .sort((a, b) => b[1] - a[1]);
      const sum = shared.reduce((total, [, product]) => total + product, 0);
      const score = sum / (mine.size * theirs.size || 1);
      return { other, score, shared: shared.map(([word]) => word) };
    })
    .filter(({ score }) => score >= RELATED)
    .sort((a, b) => b.score - a.score);
}
