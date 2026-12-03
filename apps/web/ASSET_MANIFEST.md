# MOVIVO — Manifesto de assets da landing

Fonte da verdade dos caminhos: `src/lib/landing/assets.ts` (`movivoAssets`). Um asset
**pendente** é `null` no registro: a landing renderiza um fallback premium (composição
CSS/SVG da marca) e o layout não muda quando o arquivo chega — só troque o `null` pelo
caminho público.

Legenda de status: **PENDENTE** (ainda não produzido) · **ATIVO** (em uso).

O filme antigo do Hero (`cena-hero.mp4` e seu pôster) e a silhueta do hero antigo saíram do
repositório em 2026-12-03 (sem uso). Cópias em
`movivo-docs/retirados-do-repositorio-2026-12-03/web-public/` e no histórico do Git.

## Mídia

| Asset                        | Status       | Caminho esperado (em `public/`)         | Formato recomendado                                                       | Dimensões / proporção     | Uso                                                                                        |
| ---------------------------- | ------------ | --------------------------------------- | ------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| Foto — Musculação            | **ATIVO**    | `/assets/movivo/photos/musculacao.webp` | WebP q74, P&B                                                             | 2:3, 933×1400             | Painel 01 das Modalidades                                                                  |
| Foto — Corrida               | **ATIVO**    | `/assets/movivo/photos/corrida.webp`    | WebP q74, P&B                                                             | 2:3, 933×1400             | Painel 02 das Modalidades                                                                  |
| Foto — Treino híbrido        | **ATIVO**    | `/assets/movivo/photos/hibrido.webp`    | WebP q74, P&B                                                             | 2:3, 933×1400             | Painel 04 das Modalidades (corrida na esteira, dentro da academia)                         |
| Foto — Almoço (prato)        | **ATIVO**    | `/assets/movivo/photos/pf-almoco.webp`  | WebP q78, colorida                                                        | 1:1, 720×720              | Foto que a aluna manda no WhatsApp (Hero e Como funciona): registro de refeição por foto   |
| Foto — HYROX                 | **ATIVO**    | `/assets/movivo/photos/hyrox.webp`      | WebP q74, P&B                                                             | 2:3, 933×1400             | Painel 03 das Modalidades                                                                  |
| Foto — Sombras de corredores | **ATIVO**    | `/assets/movivo/photos/sombras.webp`    | WebP q76, P&B                                                             | 2:3, 736×1104             | CTA final (coluna direita no desktop, fundo no mobile)                                     |
| Retrato do Leonardo          | **ATIVO**    | `/professional/leonardo-rodrigues.png`  | PNG 1087×1447 (1,8 MB; o next/image entrega WebP/AVIF no tamanho do card) | 3:4 (card recorta em 4:5) | Card do Responsável Técnico (seção "Quem está por trás"). A mesma foto do dashboard.       |
| Imagem Open Graph            | **PENDENTE** | `/assets/movivo/og/movivo-og.jpg`       | JPG (ou PNG)                                                              | 1200×630                  | Compartilhamento (WhatsApp, redes). Hoje o OG não tem imagem.                              |
| Logo horizontal              | **ATIVO**    | `/brand/movivo-logo-horizontal.svg`     | SVG                                                                       | 1000×260                  | Vetores reusados inline em `ui/movivo-logo.tsx` (lettering em `currentColor`) e no JSON-LD |
| Símbolo MOVIVO               | **ATIVO**    | `/brand/movivo-symbol.svg`              | SVG                                                                       | 340×260                   | Avatar da MOVIVO nas conversas e notificações ilustrativas                                 |

### Direção dos assets pendentes (resumo do briefing)

Cinematográfico, editorial, movimento real, arquitetura contemporânea brasileira
(modernismo/brutalismo, concreto, pedra, vidro, vegetação tropical controlada, luz
natural). Nada de clichês turísticos, cidades genéricas ou estética bodybuilder. Mulher
adulta jovem, athleticwear quiet luxury em tons escuros/petróleo com detalhes Verde
Pulso discretos, sem logos de terceiros. O rosto nunca é a única leitura da composição.

### Fotografia editorial (Modalidades e CTA final)

- **Tratamento único**: preto e branco, recorte 2:3, WebP. A cor da página fica com o produto
  (WhatsApp, Verde Pulso); o esporte aparece em P&B.
- **Origem**: imagens de referência fornecidas pelo Rodrigo, guardadas fora do repositório em
  `movivo-docs/retirados-do-repositorio-2026-12-03/refs-img/`.
  Recortes: `musculacao-2.jpg` (x150–1200, y420–1995, sem a marca da máquina nem o adesivo de
  aviso), `hyrox-1.jpg` (x0–986), `corrida-urbana-2.jpg` e `corrida-urbana-1.jpg` inteiras.
  Conversão: `sips` (perfil Generic Gray Gamma 2.2) + `cwebp`.
- **Não usadas**: `hyrox.jpg` (faixa "FOREVER" e logos) e `musculacao-1.jpg` (marca nas anilhas).
- **Pendência — direitos de uso**: confirmar licença/autorização de cada foto antes de publicar.
  Na foto de HYROX o boné tem um logo pequeno; se for um problema, trocar por outra imagem.
- **Pexels** (licença Pexels: uso comercial gratuito, sem atribuição obrigatória), e o almoço:
  - Treino híbrido: foto 36387537 (corrida na esteira). Recorte x0–1066 (tira a marca da esteira
    no canto direito), P&B, 933×1400.
  - Almoço: não vem do Pexels. É `refs-img/pf-almoco.jpg` (Rodrigo, mesma pasta de fora do repositório), recorte quadrado no prato
    (y670–1750), colorida (é a foto de celular que a aluna manda), 720×720. O registro da
    refeição em `chat-scripts.ts` descreve exatamente esse prato.
  - Os originais baixados ficaram fora do repositório; para refazer, baixe de novo pelo ID.

## Fontes

| Família         | Status    | Arquivos                                                      | Licença / origem                                                                                     |
| --------------- | --------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Cabinet Grotesk | **ATIVO** | `src/components/landing/fonts/CabinetGrotesk-{700,800}.woff2` | Indian Type Foundry via Fontshare — ITF Free Font License (uso comercial permitido). Auto-hospedada. |
| Satoshi         | **ATIVO** | `src/components/landing/fonts/Satoshi-{400,500,700}.woff2`    | Indian Type Foundry via Fontshare — ITF Free Font License. Auto-hospedada.                           |
| Quicksand 700   | **ATIVO** | via `next/font/google` (auto-hospedada no build)              | SIL Open Font License                                                                                |

- Cabinet Grotesk 500 foi baixada, mas nenhuma regra da landing usa esse peso; ficou de
  fora para não pré-carregar ~20 KB sem uso. Para usar, baixe o WOFF2 do Fontshare e
  inclua em `src/components/landing/fonts.ts`.
- A licença ITF FFL permite uso comercial, mas não permite redistribuir as fontes como
  produto. Se o repositório algum dia ficar público, confirme com o jurídico se manter
  os WOFF2 versionados é aceitável ou se eles devem sair do Git.
