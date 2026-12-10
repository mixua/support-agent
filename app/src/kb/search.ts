import type { KbArticle } from "../domain/load.js";

const STOP = new Set(
  "a an and are as at be by can do does for from have how i if in is it me my of on or our so that the this to was we what when where which who why will with you your".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

/** Tiny suffix stripper: enough to match "downloads"/"downloading"/"download". */
function stem(t: string): string {
  for (const suf of ["ing", "ed", "es", "s"]) {
    if (t.length > suf.length + 3 && t.endsWith(suf)) return t.slice(0, -suf.length);
  }
  return t;
}

export interface Hit {
  article: KbArticle;
  score: number;
}

/** BM25 over title (×3), tags (×2) and body. Small KB, so the index is rebuilt per instance. */
export class KbIndex {
  private docs: { article: KbArticle; tf: Map<string, number>; len: number }[];
  private df = new Map<string, number>();
  private avgLen: number;

  constructor(readonly articles: KbArticle[]) {
    this.docs = articles.map((article) => {
      const terms = [
        ...Array(3).fill(tokenize(article.title)).flat(),
        ...Array(2).fill(tokenize(article.tags.join(" "))).flat(),
        ...tokenize(article.body),
      ] as string[];
      const tf = new Map<string, number>();
      for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      return { article, tf, len: terms.length };
    });
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
  }

  has(id: string): boolean {
    return this.articles.some((a) => a.id === id);
  }

  get(id: string): KbArticle | undefined {
    return this.articles.find((a) => a.id === id);
  }

  search(query: string, k = 3): Hit[] {
    const q = [...new Set(tokenize(query))];
    const N = this.docs.length;
    const k1 = 1.2;
    const b = 0.75;
    return this.docs
      .map((d) => {
        let score = 0;
        for (const t of q) {
          const f = d.tf.get(t);
          if (!f) continue;
          const df = this.df.get(t) ?? 0;
          const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
          score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / this.avgLen)));
        }
        return { article: d.article, score: Math.round(score * 1000) / 1000 };
      })
      .filter((h) => h.score > 0)
      .sort((a, b2) => b2.score - a.score)
      .slice(0, k);
  }
}
