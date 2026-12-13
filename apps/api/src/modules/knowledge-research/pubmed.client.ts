export const PUBMED_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
export const PUBMED_TOOL = 'movivo-knowledge-research';
const TIMEOUT_MS = 15_000;
const EVIDENCE_FILTER =
  '(systematic review[pt] OR meta-analysis[pt] OR review[pt] OR practice guideline[pt] OR guideline[pt] OR consensus development conference[pt])';
export const MIN_YEAR_SPAN = 10;

export interface PubMedArticle {
  pmid: string;
  title: string;
  abstract: string;
  authors: string;
  journal: string;
  year: number | null;
  publicationType: string;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

export function plainText(xml: string): string {
  return xml
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

const first = (xml: string, tag: string) =>
  new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1] ?? '';
const all = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(
    (match) => match[1] ?? '',
  );

function authorsOf(article: string): string {
  const names = all(article, 'Author').map((author) =>
    [plainText(first(author, 'LastName')), plainText(first(author, 'Initials'))]
      .filter(Boolean)
      .join(' '),
  );
  const named = names.filter(Boolean);
  const shown = named.slice(0, 3).join(', ');
  return (named.length > 3 ? `${shown} et al.` : shown).slice(0, 300);
}

function yearOf(article: string): number | null {
  const pubDate = first(article, 'PubDate');
  const year = /\d{4}/.exec(first(pubDate, 'Year') || first(pubDate, 'MedlineDate'))?.[0];
  return year ? Number(year) : null;
}

export function parsePubMedArticles(xml: string): PubMedArticle[] {
  return all(xml, 'PubmedArticle').flatMap((article) => {
    const pmid = plainText(first(article, 'PMID'));
    const title = plainText(first(article, 'ArticleTitle'));
    const abstract = all(first(article, 'Abstract'), 'AbstractText')
      .map(plainText)
      .filter(Boolean)
      .join(' ');
    if (!/^\d{1,12}$/.test(pmid) || !title || !abstract) return [];
    return [
      {
        pmid,
        title: title.slice(0, 500),
        abstract: abstract.slice(0, 6_000),
        authors: authorsOf(article),
        journal: plainText(first(article, 'Title')).slice(0, 300),
        year: yearOf(article),
        publicationType: all(article, 'PublicationType')
          .map(plainText)
          .filter((type) => type !== 'Journal Article')
          .slice(0, 2)
          .join(', ')
          .slice(0, 80),
      },
    ];
  });
}

export function evidenceTerm(term: string, now: Date): string {
  const to = now.getUTCFullYear();
  return `(${term}) AND ${EVIDENCE_FILTER} AND ("${to - MIN_YEAR_SPAN}"[dp] : "${to}"[dp]) AND english[la] AND hasabstract`;
}

export function pubMedUrl(pmid: string): string {
  return `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
}

export class PubMedClient {
  constructor(private readonly http: typeof fetch = fetch) {}

  async search(term: string, max: number, now: Date = new Date()): Promise<string[]> {
    const params = new URLSearchParams({
      db: 'pubmed',
      term: evidenceTerm(term, now),
      retmax: String(max),
      sort: 'relevance',
      retmode: 'json',
      tool: PUBMED_TOOL,
    });
    const body = (await this.get(`${PUBMED_BASE}/esearch.fcgi?${params}`).then((response) =>
      response.json(),
    )) as { esearchresult?: { idlist?: unknown } };
    const ids = body.esearchresult?.idlist;
    return Array.isArray(ids)
      ? ids.filter((id): id is string => typeof id === 'string' && /^\d{1,12}$/.test(id))
      : [];
  }

  async fetchArticles(pmids: readonly string[]): Promise<PubMedArticle[]> {
    if (pmids.length === 0) return [];
    const params = new URLSearchParams({
      db: 'pubmed',
      id: pmids.join(','),
      retmode: 'xml',
      rettype: 'abstract',
      tool: PUBMED_TOOL,
    });
    const xml = await this.get(`${PUBMED_BASE}/efetch.fcgi?${params}`).then((response) =>
      response.text(),
    );
    return parsePubMedArticles(xml);
  }

  private async get(url: string): Promise<Response> {
    const response = await this.http(url, {
      headers: { Accept: 'application/json, text/xml' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`PubMed respondeu ${response.status}`);
    return response;
  }
}
