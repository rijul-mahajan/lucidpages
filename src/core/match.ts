/**
 * Reference marks, escaped or not, the labels we add for pages and pictures, and tags, which
 * models add and leave out as they like. None of it is quotable.
 */
const REFERENCES =
  /\\?\[(?:\d{1,3}|[a-z]|note \d+|citation needed|Page \d+|Image: [^\]]*)\\?\]|<\/?\w+>/gi;
/** Shorter than this, a match could be a coincidence. */
const MIN_LETTERS = 8;

/** A text reduced to its letters and digits, remembering where each one was. */
export interface Letters {
  text: string;
  at: number[];
}

/** Makes texts comparable whatever their spacing, punctuation, case, accents and markup. */
export function lettersOf(source: string): Letters {
  const at: number[] = [];
  let text = "";
  let index = 0;
  for (const char of source.replace(REFERENCES, (mark) => " ".repeat(mark.length))) {
    for (const letter of char.normalize("NFKD").toLowerCase())
      if (/[\p{L}\p{N}]/u.test(letter)) {
        text += letter;
        for (let unit = 0; unit < letter.length; unit++) at.push(index);
      }
    index += char.length;
  }
  return { text, at };
}

/** Start and end of every place where a quote appears in the source text. */
export function findQuote(source: Letters, quote: string): [start: number, end: number][] {
  const { text } = lettersOf(quote);
  const found: [number, number][] = [];
  if (text.length < MIN_LETTERS) return found;
  for (let i = source.text.indexOf(text); i >= 0; i = source.text.indexOf(text, i + text.length))
    found.push([source.at[i], source.at[i + text.length - 1] + 1]);
  return found;
}
