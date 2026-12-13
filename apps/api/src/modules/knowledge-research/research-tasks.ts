import { z } from 'zod';

import { defineAgentTask, type Validator, type Violation } from '../../core/agents/agent-task';

export const researchQueryInputSchema = z.object({
  query: z.string().min(8).max(200),
  concern: z.string().min(1).max(300),
  domain: z.enum(['TRAINING', 'NUTRITION']),
});
export type ResearchQueryInput = z.infer<typeof researchQueryInputSchema>;

export const researchQueryOutputSchema = z.object({
  term: z.string().trim().min(3).max(200),
});
export type ResearchQueryOutput = z.infer<typeof researchQueryOutputSchema>;

const TERM_ALLOWED = /^[A-Za-z0-9 ()"'\-/]+$/;

export const researchQueryValidators: Validator<ResearchQueryInput, ResearchQueryOutput>[] = [
  (_input, output): Violation[] =>
    TERM_ALLOWED.test(output.term)
      ? []
      : [
          {
            path: 'term',
            message:
              'use só palavras em inglês, AND, OR, aspas e parênteses, sem acento nem campo [tag]',
          },
        ],
];

export const researchQueryTask = defineAgentTask<ResearchQueryInput, ResearchQueryOutput>({
  id: 'research.search_terms',
  role: 'Pesquisador da MOVIVO. Você transforma uma dúvida de treino ou nutrição em uma busca no PubMed.',
  instructions: `Escreva a busca em inglês para o PubMed que encontre revisões, consensos e diretrizes sobre o tema recebido.

Regras:
1. Use os termos técnicos em inglês (ex.: "patellofemoral pain" AND "resistance training").
2. Só palavras, aspas, parênteses, AND e OR. Sem campos entre colchetes, sem filtro de ano ou tipo: o sistema aplica.
3. Curta: de 2 a 4 conceitos.
4. Nada de dado pessoal.`,
  tier: 'FAST',
  methodology: [],
  state: [],
  input: researchQueryInputSchema,
  output: researchQueryOutputSchema,
  validators: researchQueryValidators,
  maxCorrectionRounds: 1,
});

export const articleSummaryInputSchema = z.object({
  concern: z.string().min(1).max(300),
  query: z.string().min(1).max(200),
  title: z.string().min(1).max(500),
  abstract: z.string().min(1).max(6_000),
  publicationType: z.string().max(80),
  year: z.number().int().nullable(),
});
export type ArticleSummaryInput = z.infer<typeof articleSummaryInputSchema>;

export const articleSummaryOutputSchema = z.object({
  relevant: z.boolean(),
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(80).max(2_500),
  keyPoints: z.array(z.string().trim().min(5).max(240)).min(1).max(6),
});
export type ArticleSummaryOutput = z.infer<typeof articleSummaryOutputSchema>;

export const articleSummaryValidators: Validator<ArticleSummaryInput, ArticleSummaryOutput>[] = [
  (input, output) => {
    const abstract = input.abstract.toLowerCase();
    const copied = output.keyPoints
      .concat(output.summary.split(/(?<=[.!?])\s+/))
      .filter((sentence) => sentence.length > 60 && abstract.includes(sentence.toLowerCase()));
    return copied.length > 0
      ? [{ path: 'summary', message: 'escreva com as suas palavras, sem copiar frases do resumo' }]
      : [];
  },
];

export const articleSummaryTask = defineAgentTask<ArticleSummaryInput, ArticleSummaryOutput>({
  id: 'research.summarize_article',
  role: 'Pesquisador da MOVIVO. Você lê o resumo de um artigo científico e escreve, em português, o que ele traz de útil para orientar alunos de treino e nutrição.',
  instructions: `Leia o título e o resumo do artigo e decida se ele responde ao tema recebido ("concern" e "query").

Regras:
1. relevant: true só se o artigo trata do tema, em pessoas parecidas com alunos de academia, corrida ou nutrição esportiva, e traz conclusão útil para a prática. Caso contrário, false.
2. title: o título do artigo traduzido para o português, curto.
3. summary: de 3 a 6 frases em português, com as suas palavras (não copie frases do resumo), dizendo o tipo de estudo, a população, o que foi encontrado e os limites da evidência. Sem exagerar a certeza.
4. keyPoints: de 1 a 6 pontos práticos, curtos, que um treinador ou nutricionista usaria para orientar o aluno.
5. Não invente dado que não esteja no resumo.`,
  tier: 'REASONING',
  methodology: [],
  state: [],
  input: articleSummaryInputSchema,
  output: articleSummaryOutputSchema,
  validators: articleSummaryValidators,
  maxCorrectionRounds: 1,
});
