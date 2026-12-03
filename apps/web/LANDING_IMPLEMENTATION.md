# Landing pública MOVIVO — página de vendas da v2

Rota: `/` (`src/app/page.tsx` → `src/components/landing/landing.tsx`).
Stack: Next.js 16 (App Router, webpack), React 19, CSS Modules, GSAP 3.15 + ScrollTrigger
(carregado sob demanda, só nos efeitos de seção). Sem WebGL.

Assets e fontes: ver [`ASSET_MANIFEST.md`](./ASSET_MANIFEST.md).

## 1. Objetivo e regras

A página vende. Ela existe para o visitante entender a oferta em segundos e começar o
teste grátis. Regras que valem para qualquer mudança:

- **Um caminho de conversão**: todo CTA leva ao trial pela anamnese (`/anamnese?plano=ID`).
  Nada de links para fora da página além do rodapé legal e do Instagram.
- **Só fatos do produto**: cada função citada existe no código da v2. Nada de roadmap
  (Strava, por exemplo, está fora do escopo e não aparece).
- **Sem prova social inventada**: nenhum depoimento, nota, contador de alunos, "mais
  vendido" ou resultado. Quando houver depoimentos reais e autorizados, eles entram numa
  seção própria antes da oferta.
- **Sem urgência artificial**: nada de contador, vaga limitada ou promoção fictícia.
- **Transparência sobre IA**: a IA não é a promessa, mas a página diz com clareza que
  quem conversa no WhatsApp é a assistente da MOVIVO (IA) trabalhando dentro de regras
  definidas por profissionais (seção "Quem está por trás" e FAQ).
- **Guardrails de linguagem**: nada de "diagnóstico", "tratamento", "cura", "resultado
  garantido"; nunca "médico"/"nutricionista" (a MOVIVO não apresenta CRM/CRN na página).
  `landing.test.tsx` trava esses termos.

## 2. Sequência da página

Dez atos (antes eram treze seções). Blocos fundidos mantêm a própria âncora e o próprio
`section_view_*`.

| #   | Seção (componente)                 | id                     | Papel na decisão                                                                                                                       |
| --- | ---------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| —   | Hero (`hero.tsx`)                  | `topo`                 | A dor no H1 ("Largou o treino e a dieta de novo? O problema não era você."), o como, CTA, risco zero, preço "a partir de" e selo CREF. |
| 01  | Manifesto (`manifesto.tsx`)        | `o-problema`           | Problema sem culpa; bloco `a-solucao`: "Treino. Nutrição. Acompanhamento. Uma estratégia só."                                          |
| 02  | Como funciona (`how-it-works.tsx`) | `como-funciona`        | 4 passos (anamnese real no Safari + 3 telas do WhatsApp); bloco `whatsapp`: "Sem baixar outro aplicativo" + CTA.                       |
| 03  | Acompanhamento (`follow-up.tsx`)   | `acompanhamento`       | O que evita o recomeço: ritmo real (dia, semana, mês, ciclo) e "quando a semana sai do roteiro" + CTA.                                 |
| 04  | Confiança (`trust.tsx`)            | `quem-esta-por-tras`   | Logo depois de a dúvida "é só uma IA?" nascer: metodologia, regras, avaliação humana, CREF, transparência de IA.                       |
| 05  | Modalidades (`modalities.tsx`)     | `modalidades`          | Fotografia P&B por modalidade; bloco `para-quem`: dois blocos iguais (é / não é para você).                                            |
| 06  | Nutrição (`nutrition.tsx`)         | `nutricao`             | Plano alimentar integrado; conversa roteirizada de refeição adaptada.                                                                  |
| 07  | Oferta (`pricing.tsx`)             | `planos`               | Um cartão: período (segmentos) → preço → CTA → risco zero; preço por dia derivado do catálogo; incluso logo abaixo.                    |
| 08  | FAQ (`faq.tsx`)                    | `perguntas-frequentes` | Objeções de compra, risco e confiança primeiro (mesma lista do JSON-LD `FAQPage`).                                                     |
| —   | CTA final (`final-cta.tsx`)        | `comecar`              | Responde o H1 em corpo de cartaz ("Desta vez, o plano acompanha você.") + foto dos corredores.                                         |

Racional da copy, variações testáveis e guardrails: `movivo-docs/docs/landing-copy/17-relatorio-bruno.md` (fora deste repositório).

Temas: escuro (Hero) → Névoa (01) → branco (02) → escuro (03) → Névoa (04) → escuro (05) →
Névoa (06) → escuro (07) → Névoa (08) → escuro (CTA final). A ordem das seções preserva essa
alternância: mudar a ordem exige conferir que dois atos do mesmo tema não fiquem colados.

### Direção visual

- **Revista esportiva × instrumento preciso.** Tipografia como imagem: um título em corpo de
  cartaz (`landing.poster`) por ato, no máximo; o resto em H2 comum.
- **Rótulo de seção** (`ui/section-index.tsx`): só o nome ("O problema"), aberto por um traço
  curto em Coral Vivo, sem numeração.
- **Cor**: Verde Pulso só em CTA, estado ativo e sinal "ao vivo". Coral no máximo uma vez por
  tela (a "força de vontade" riscada, o "Para deixar claro", o selo "Recomendado").
- **Fotografia**: P&B, recorte 2:3, sangrando no escuro (ver `ASSET_MANIFEST.md`).
- **Listas, não cartões**: linhas finas e numeração tabular no lugar de caixas arredondadas.
- **Materiais**: vidro só no cromo flutuante (navbar, CTA fixo, barra do Safari), com versão
  sólida em `prefers-reduced-transparency`.

### iPhone + WhatsApp (`ui/iphone.tsx`, `ui/whatsapp.tsx`, `ui/scripted-chat.tsx`)

- Aparelho em HTML/CSS nas proporções reais (tela 393 × 852 pt, cantos 55 pt, Dynamic
  Island 126 × 37 pt), escalado por container query: nítido em qualquer tela, sem imagem.
  `--phone-w` define a largura; `--status-color` troca a cor da barra de status por tela.
- WhatsApp para iOS, modo claro: cores do app (#EFEAE2, #D9FDD3, #111B21, tiques #53BDEB,
  enviar #1DAA61), balões de texto, PDF e foto, rabicho, hora, "digitando…" no topo.
  Fundo liso (os desenhos do papel de parede são arte da Meta); ícones desenhados à parte.
- `ScriptedChat`: a conversa acontece sozinha. O aluno digita no campo (com cursor e botão
  verde de enviar) e só depois a mensagem aparece; a MOVIVO fica "digitando…" no topo e
  responde. Começa quando o aparelho entra na tela, pausa fora dela, fica parada 7s no fim
  e recomeça. Movimento reduzido: conversa completa, parada e rolável. Sem JS: tudo no HTML.
- Roteiros em `sections/chat-scripts.ts`, com os textos no formato exato da API (a fonte de
  cada um está no cabeçalho do arquivo). Nome, horários e números são ilustrativos e batem
  entre si; legenda "Conversa ilustrativa".
- Safari do iOS (`ui/safari.tsx`) para a anamnese: a página reproduz a etapa 2 de 9 real
  (mesmos textos, cores e Hanken Grotesk).
- Sem selo de verificado: a MOVIVO não tem verificação da Meta.

### Movimento (critério: skills de Emil Kowalski)

Menos movimento, com propósito. Curvas: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` e
`--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` (GSAP: `power4.out`). Nunca `ease-in`.

| Onde                   | O que acontece                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Hero                   | Uma coreografia em CSS (passos de ~120ms); o H1 sobe sem começar invisível (LCP); o iPhone sobe e a conversa roteirizada começa (ver acima).  |
| Manifesto (assinatura) | `converge`: as três palavras saem desalinhadas e se alinham com o scroll (scrub, sem pin).                                                    |
| Como funciona          | Troca de tela do aparelho com 2px de desfoque; telas estáticas.                                                                               |
| Modalidades (desnível) | `lift`: os quatro painéis entram alinhados; com o scroll, Corrida e Híbrido sobem juntos (Musculação e HYROX ficam) (desktop, scrub sem pin). |
| Fotografias            | Cortina `clip-path` de cima para baixo, uma vez (`[data-reveal-media]`).                                                                      |
| Títulos de cartaz      | Máscara por linha, uma vez (`RevealLines` → `[data-reveal-lines]`).                                                                           |
| Nutrição               | Conversa roteirizada (mesmo motor do Hero), só enquanto o aparelho está na tela.                                                              |
| Acompanhamento         | Linha do ritmo avança com o scroll.                                                                                                           |
| Oferta                 | O preço novo assenta com 2px de desfoque ao trocar o período.                                                                                 |
| Oferta (borda viva)    | Feixe verde → coral percorre a borda do cartão (7s, `@property`); parado com movimento reduzido.                                              |
| Botões                 | `scale(0.97)` em 160ms ao apertar; hover só muda tom (ponteiro fino).                                                                         |

Removido de propósito: filme de fundo no Hero, reveal em todo bloco de texto, loops infinitos decorativos
(notificações flutuando, pulso viajando, "respiração"), drift/aceleração do filme no scroll,
giro 3D do aparelho, botão magnético, WebGL do CTA final. Movimento reduzido mostra tudo no
estado final; o runtime só esconde o que está abaixo da dobra.

## 3. Arquitetura

```
src/lib/landing/          fontes únicas de verdade (sem JSX)
  pricing.ts              planos derivados de @movivo/shared, OFFER_INCLUDES, lowestMonthlyCents, lowestDailyCents
  faq.ts                  FAQ (seção + JSON-LD); preço sempre do catálogo
  seo.ts                  title, description, textos do JSON-LD
  analytics.ts            eventos e seções rastreadas
  site.ts                 SECTION_IDS, navegação, rodapé, Responsável Técnico
  assets.ts               registro de mídia
src/components/landing/
  ui/chat.tsx             aparelho + conversa do WhatsApp (Phone, Bubble, DocAttachment, MacroLines…)
  ui/pulse-button.tsx     PulseLink / TrialCta (fluxo do trial)
  sections/               uma seção por arquivo (+ .module.css)
  ui/section-index.tsx    índice editorial dos atos
  motion/effects.ts       chat (conversa em loop), converge (assinatura), howItWorks (passo ativo), adaptive (ritmo), footer
```

- Seções são Server Components; client só onde há estado (oferta, CTAs, menu, drawer).
- As conversas ilustrativas usam o formato das mensagens reais (`training/messages.ts`,
  `nutrition/food-chat.ts`, `conversation/messages.ts`) e trazem a legenda "ilustrativa".
- O preloader foi removido: a primeira dobra aparece sem espera.

## 4. Fluxo de negócio

- CTA do Hero → `/anamnese?plano=MONTHLY` (plano trocável no checkout).
- Oferta → `/anamnese?plano=<período escolhido>` (começa no recomendado do catálogo).
- Todos os demais CTAs também vão direto à anamnese: com o período escolhido na visita ou,
  sem escolha, com o mensal (trocável no checkout). Só o link "Planos" do menu rola até a oferta.
- O trial (7 dias, sem cartão, sem cobrança automática) começa ao concluir a anamnese
  (`ConversionSequenceWorker.handleTrialStart`). Depois, `/assinar` (Asaas).
- Cancelamento a qualquer momento e direito de arrependimento de 7 dias: Termos de Uso §7.

## 5. Preços

Fonte única: `SUBSCRIPTION_PRICING` em `packages/shared/src/schemas/subscription.schema.ts`
(Mensal R$ 79,90; Trimestral R$ 75,90/mês; Semestral R$ 71,90/mês, recomendado; Anual
R$ 67,90/mês). O "a partir de" do Hero e do CTA final é `lowestMonthlyCents()`. Nenhum
número de preço é digitado na landing.

## 6. Analytics

`src/lib/landing/analytics.ts` (PostHog sob demanda; sem key, nada é enviado; nenhuma
propriedade pessoal, só `plan`/`item`).

- CTAs: `hero_start_trial`, `hero_learn_more`, `nav_start_trial`, `whatsapp_start_trial`,
  `follow_up_start_trial`, `pricing_start_trial`, `sticky_mobile_start_trial`,
  `final_start_trial`, `footer_start_trial`.
- Período: `pricing_select_{monthly,quarterly,semiannual,annual}`.
- Funil: `form_started` (clique que de fato leva à anamnese). A conclusão da contratação
  é registrada no fluxo de assinatura, fora da landing.
- Seções (uma vez por visita): `section_view_{hero,problem,solution,how_it_works,whatsapp,modalities,nutrition,follow_up,audience,pricing,trust,faq}`.

## 7. SEO, acessibilidade e performance

- `title`/`description`/Open Graph em `seo.ts`; JSON-LD com Organization, WebSite,
  WebPage, Service (ofertas do catálogo) e FAQPage.
- Um H1 (a headline da oferta); H2 por seção; skip link; foco visível; rádios nativos
  na oferta; conversas com rótulo e legenda; movimento reduzido mostra tudo no estado final.
- Primeira pintura só com HTML + CSS; o H1 (texto) é o LCP e sobe sem começar invisível;
  sem vídeo na página; GSAP sob demanda; sem WebGL.

## 8. QA

```bash
pnpm --filter @movivo/web run typecheck
pnpm exec eslint apps/web --max-warnings=0
pnpm --filter @movivo/web run test          # inclui landing.test.tsx e pricing-plans.test.tsx
pnpm --filter @movivo/web run test:e2e      # home.e2e.ts: oferta, CTAs, menu, overflow 320–3440px
```
