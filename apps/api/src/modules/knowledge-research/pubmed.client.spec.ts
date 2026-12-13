import { describe, expect, it, vi } from 'vitest';

import {
  evidenceTerm,
  parsePubMedArticles,
  plainText,
  PUBMED_TOOL,
  PubMedClient,
  pubMedUrl,
} from './pubmed.client';

const article = (pmid: string, extra = '') => `
<PubmedArticle>
  <MedlineCitation>
    <PMID Version="1">${pmid}</PMID>
    <Article>
      <Journal><Title>British Journal of Sports Medicine</Title>
        <JournalIssue><PubDate><Year>2024</Year></PubDate></JournalIssue>
      </Journal>
      <ArticleTitle>Exercise for <i>patellofemoral</i> pain &amp; function</ArticleTitle>
      <Abstract>
        <AbstractText Label="BACKGROUND">First part.</AbstractText>
        <AbstractText>Second &lt;part&gt; &#233;.</AbstractText>
      </Abstract>
      <AuthorList>
        <Author><LastName>Silva</LastName><Initials>A</Initials></Author>
        <Author><LastName>Souza</LastName><Initials>B</Initials></Author>
        <Author><LastName>Lima</LastName><Initials>C</Initials></Author>
        <Author><LastName>Costa</LastName><Initials>D</Initials></Author>
        <Author><CollectiveName>Grupo</CollectiveName></Author>
      </AuthorList>
      <PublicationTypeList>
        <PublicationType>Journal Article</PublicationType>
        <PublicationType>Systematic Review</PublicationType>
      </PublicationTypeList>
    </Article>
  </MedlineCitation>
  ${extra}
</PubmedArticle>`;

describe('leitura do PubMed', () => {
  it('extrai título, resumo, autores, revista, ano e tipo, sem marcação', () => {
    const [parsed] = parsePubMedArticles(`<PubmedArticleSet>${article('123')}</PubmedArticleSet>`);
    expect(parsed).toEqual({
      pmid: '123',
      title: 'Exercise for patellofemoral pain & function',
      abstract: 'First part. Second <part> é.',
      authors: 'Silva A, Souza B, Lima C et al.',
      journal: 'British Journal of Sports Medicine',
      year: 2024,
      publicationType: 'Systematic Review',
    });
  });

  it('descarta artigo sem resumo, sem título ou com PMID inválido; ano por MedlineDate', () => {
    const noAbstract = article('1').replace(/<Abstract>[\s\S]*<\/Abstract>/, '');
    const noTitle = article('2').replace(/<ArticleTitle>[\s\S]*<\/ArticleTitle>/, '');
    const badId = article('x1');
    const medline = article('3')
      .replace('<Year>2024</Year>', '<MedlineDate>2019 Jan-Feb</MedlineDate>')
      .replace(/<AuthorList>[\s\S]*<\/AuthorList>/, '');
    const noDate = article('4').replace('<Year>2024</Year>', '');
    const parsed = parsePubMedArticles(noAbstract + noTitle + badId + medline + noDate);
    expect(parsed.map((item) => [item.pmid, item.year, item.authors])).toEqual([
      ['3', 2019, ''],
      ['4', null, 'Silva A, Souza B, Lima C et al.'],
    ]);
  });

  it('texto puro troca entidades conhecidas e mantém as desconhecidas', () => {
    expect(plainText('<b>a</b> &quot;b&quot; &apos;c&apos; &nbsp;')).toBe(`a "b" 'c' &nbsp;`);
  });

  it('a busca filtra revisões, consensos e diretrizes dos últimos anos em inglês', () => {
    const term = evidenceTerm('"patellofemoral pain"', new Date('2026-12-12T00:00:00Z'));
    expect(term).toContain('("patellofemoral pain")');
    expect(term).toContain('systematic review[pt]');
    expect(term).toContain('"2016"[dp] : "2026"[dp]');
    expect(term).toContain('english[la]');
    expect(pubMedUrl('123')).toBe('https://pubmed.ncbi.nlm.nih.gov/123/');
  });
});

describe('PubMedClient', () => {
  const ok = (body: unknown, text = '') =>
    ({ ok: true, status: 200, json: async () => body, text: async () => text }) as Response;

  it('busca os ids com nome de ferramenta genérico, sem e-mail', async () => {
    const http = vi.fn().mockResolvedValue(ok({ esearchresult: { idlist: ['11', 'x', 12] } }));
    const client = new PubMedClient(http as never);
    expect(await client.search('"knee pain"', 5, new Date('2026-01-01T00:00:00Z'))).toEqual(['11']);
    const url = new URL(http.mock.calls[0]?.[0] as string);
    expect(url.pathname).toContain('esearch.fcgi');
    expect(url.searchParams.get('tool')).toBe(PUBMED_TOOL);
    expect(url.searchParams.get('retmax')).toBe('5');
    expect(url.searchParams.has('email')).toBe(false);
  });

  it('sem lista de ids, devolve vazio', async () => {
    const client = new PubMedClient(vi.fn().mockResolvedValue(ok({})) as never);
    expect(await client.search('termo', 5)).toEqual([]);
  });

  it('busca os resumos dos ids e não chama a rede sem id', async () => {
    const http = vi.fn().mockResolvedValue(ok(null, article('77')));
    const client = new PubMedClient(http as never);
    expect(await client.fetchArticles([])).toEqual([]);
    expect(http).not.toHaveBeenCalled();
    const [parsed] = await client.fetchArticles(['77']);
    expect(parsed?.pmid).toBe('77');
    expect(new URL(http.mock.calls[0]?.[0] as string).searchParams.get('id')).toBe('77');
  });

  it('erro do PubMed sobe com o código', async () => {
    const http = vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response);
    await expect(new PubMedClient(http as never).search('termo', 5)).rejects.toThrow('429');
  });

  it('usa o fetch global por padrão', () => {
    expect(new PubMedClient()).toBeInstanceOf(PubMedClient);
  });
});
