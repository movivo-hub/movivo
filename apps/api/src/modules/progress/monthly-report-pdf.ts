import type {
  CanvasElement,
  Content,
  ContentCanvas,
  ContentColumns,
  ContentStack,
  TableCell,
} from 'pdfmake/interfaces';

import type { PhotoAngle, WeekMetrics } from '@movivo/shared';

import { addDays } from '../planning/calc/week-planner';
import { pdfText } from '../planning/plan-pdf';
import {
  br,
  build,
  caps,
  COLOR,
  CONTENT_WIDTH,
  guidelinesTable,
  infoGrid,
  infoRow,
  sectionTitle,
} from '../planning/protocol-pdf';
import {
  formatDuration,
  monthLabel,
  ownWorkoutsText,
  previousMonth,
  type MonthlyReport,
} from './monthly-report';
import type { PhotoPair } from './progress-photos';

const W = CONTENT_WIDTH;
const GAP = 10;
const PAD = 14;
const LABEL_W = 104;
const CELL_PAD = 5;

const ANGLE_LABELS: Readonly<Record<PhotoAngle, string>> = {
  FRONT: 'Frente',
  BACK: 'Costas',
  LEFT: 'Lado esquerdo',
  RIGHT: 'Lado direito',
};

const decimal = (value: number, digits = 1) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const capsCenter = (text: string, color: string = COLOR.musgo): Content => ({
  text: text.toUpperCase(),
  font: 'JetBrainsMono',
  fontSize: 7.5,
  bold: true,
  characterSpacing: 1,
  color,
  alignment: 'center',
});
const shortDate = (iso: string) => br(iso).slice(0, 5);
const share = (done: number, total: number) => (total > 0 ? Math.min(done / total, 1) : 0);
const centered = (width: number, node: Content): ContentColumns => ({
  columns: [
    { width: '*', text: '' },
    { width, stack: [node] },
    { width: '*', text: '' },
  ],
  columnGap: 0,
});

function cardsRow(cells: Content[][], inner = PAD): Content {
  const width = (W - (cells.length - 1) * GAP - cells.length * 2 * inner) / cells.length;
  return {
    table: {
      widths: cells.map(() => width),
      body: [cells.map((stack): TableCell => ({ stack }))],
    },
    layout: {
      fillColor: () => COLOR.nevoa,
      hLineWidth: () => 0,
      vLineWidth: (i: number) => (i > 0 && i < cells.length ? GAP : 0),
      vLineColor: () => COLOR.branco,
      paddingLeft: () => inner,
      paddingRight: () => inner,
      paddingTop: () => inner,
      paddingBottom: () => inner,
    },
  };
}

function ring(fraction: number, size: number, color: string): CanvasElement[] {
  const c = size / 2;
  const r = c - 5;
  const steps = Math.max(2, Math.round(72 * fraction));
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * fraction * i) / steps;
    return { x: c + r * Math.cos(angle), y: c + r * Math.sin(angle) };
  });
  return [
    { type: 'ellipse', x: c, y: c, r1: r, r2: r, lineWidth: 8, lineColor: COLOR.nevoaElevada },
    ...(fraction > 0
      ? [
          {
            type: 'polyline',
            points,
            lineWidth: 8,
            lineColor: color,
            lineCap: 'round',
          } as CanvasElement,
        ]
      : []),
  ];
}

function kpiCard(label: string, done: number, total: number, detail: string): Content[] {
  const size = 78;
  const fraction = share(done, total);
  return [
    capsCenter(label, COLOR.musgo),
    { ...centered(size, { canvas: ring(fraction, size, COLOR.petroleo) }), margin: [0, 10, 0, 0] },
    {
      text: total > 0 ? `${Math.round(fraction * 100)}%` : '-',
      font: 'JetBrainsMono',
      bold: true,
      fontSize: 15,
      color: COLOR.petroleo,
      alignment: 'center',
      margin: [0, -(size / 2 + 11), 0, size / 2 - 11],
    },
    {
      text: total > 0 ? `${done} de ${total}` : 'Nenhuma no mês',
      font: 'JetBrainsMono',
      bold: true,
      fontSize: 10,
      alignment: 'center',
      margin: [0, 10, 0, 3],
    },
    { text: detail, fontSize: 8, color: COLOR.musgo, alignment: 'center', lineHeight: 1.3 },
  ];
}

export function comparison(report: MonthlyReport): string {
  const previous = monthLabel(previousMonth(`${report.month}-15`)).split(' de ')[0];
  if (report.previousRate === null) return 'Primeiro mês acompanhado.';
  const points =
    Math.round(share(report.sessions.done, report.sessions.planned) * 100) -
    Math.round(report.previousRate * 100);
  if (points === 0) return `Igual a ${previous}.`;
  return `${Math.abs(points)} pontos ${points > 0 ? 'acima' : 'abaixo'} de ${previous}.`;
}

function summaryCards(report: MonthlyReport): Content {
  const { sessions, checkIns, weeks } = report;
  return cardsRow([
    kpiCard(
      'Sessões feitas',
      sessions.done,
      sessions.planned,
      sessions.own > 0
        ? `${comparison(report)} Mais ${ownWorkoutsText(sessions.own)}.`
        : comparison(report),
    ),
    kpiCard(
      'Sessões-chave',
      sessions.keyDone,
      sessions.keyPlanned,
      'As que mais movem o seu resultado.',
    ),
    kpiCard(
      'Check-ins',
      checkIns.answered,
      weeks.length,
      'Cada resposta ajusta a semana seguinte.',
    ),
  ]);
}

function weekGrid(
  weeks: readonly WeekMetrics[],
  rows: { label: string; top?: number; cells: (week: WeekMetrics, width: number) => TableCell }[],
  extra?: { title: string; width: number; cells: TableCell[] },
): Content {
  const extraW = extra ? extra.width + 2 * CELL_PAD : 0;
  const colW = (W - LABEL_W - extraW - (weeks.length + 1) * 2 * CELL_PAD) / weeks.length;
  const head: TableCell[] = [
    { text: '' },
    ...weeks.map((week, i): TableCell => ({
      stack: [
        { text: `SEM. ${i + 1}`, font: 'JetBrainsMono', fontSize: 7.5, bold: true },
        { text: shortDate(week.weekStart), font: 'JetBrainsMono', fontSize: 7.5 },
      ],
      alignment: 'center',
      color: COLOR.branco,
    })),
    ...(extra
      ? [
          {
            text: extra.title.toUpperCase(),
            font: 'JetBrainsMono',
            fontSize: 7.5,
            bold: true,
            alignment: 'center',
            color: COLOR.branco,
            margin: [0, 4, 0, 0],
          } as TableCell,
        ]
      : []),
  ];
  return {
    table: {
      widths: [LABEL_W, ...weeks.map(() => colW), ...(extra ? [extra.width] : [])],
      body: [
        head,
        ...rows.map(({ label, top, cells }, r): TableCell[] => [
          { text: label, fontSize: 9, bold: true, margin: [4, top ?? 0, 0, 0] },
          ...weeks.map((week) => cells(week, colW)),
          ...(extra ? [extra.cells[r] as TableCell] : []),
        ]),
      ],
    },
    layout: {
      fillColor: (i: number) =>
        i === 0 ? COLOR.petroleo : i % 2 === 0 ? COLOR.nevoaElevada : COLOR.nevoa,
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => CELL_PAD,
      paddingRight: () => CELL_PAD,
      paddingTop: (i: number) => (i === 0 ? 7 : 9),
      paddingBottom: (i: number) => (i === 0 ? 7 : 9),
    },
  };
}

const BAR_H = 54;
const BAR_W = 22;

function sessionsCell(week: WeekMetrics, colW: number, top: number): TableCell {
  if (week.planned === 0)
    return { text: 'Sem sessão', fontSize: 8, color: COLOR.musgo, alignment: 'center' };
  const x = (colW - BAR_W) / 2;
  const planned = (BAR_H * week.planned) / top;
  const done = (BAR_H * Math.min(week.done, week.planned)) / top;
  const complete = week.done >= week.planned;
  return {
    stack: [
      {
        canvas: [
          {
            type: 'rect',
            x,
            y: BAR_H - planned,
            w: BAR_W,
            h: planned,
            r: 3,
            color: COLOR.musgoTenue,
          },
          ...(done > 0
            ? [
                {
                  type: 'rect',
                  x,
                  y: BAR_H - done,
                  w: BAR_W,
                  h: done,
                  r: 3,
                  color: complete ? COLOR.pulso : COLOR.petroleo,
                } as CanvasElement,
              ]
            : []),
        ],
      },
      {
        text: `${week.done} de ${week.planned}`,
        font: 'JetBrainsMono',
        fontSize: 8.5,
        bold: true,
        alignment: 'center',
        margin: [0, 6, 0, 0],
      },
    ],
  };
}

function dots(
  filled: number,
  total: number,
  colW: number,
  size: number,
  gap: number,
): ContentCanvas {
  const width = total * size + (total - 1) * gap;
  const start = (colW - width) / 2;
  return {
    canvas: Array.from({ length: total }, (_, i): CanvasElement => {
      const x = start + i * (size + gap);
      return i < filled
        ? { type: 'rect', x, y: 0, w: size, h: size, r: size / 2, color: COLOR.petroleo }
        : {
            type: 'rect',
            x: x + 0.5,
            y: 0.5,
            w: size - 1,
            h: size - 1,
            r: size / 2,
            lineWidth: 1,
            lineColor: COLOR.musgo,
          };
    }),
  };
}

function legend(items: readonly (readonly [string, string])[]): Content {
  return {
    columns: items.map(([color, label]) => ({
      width: 'auto',
      columns: [
        { width: 9, canvas: [{ type: 'rect', x: 0, y: 1.5, w: 8, h: 8, r: 2, color }] },
        { width: 'auto', text: label, fontSize: 8, color: COLOR.musgo },
      ],
      columnGap: 5,
    })),
    columnGap: 16,
    margin: [0, 8, 0, 0],
  };
}

function weekSection(report: MonthlyReport): Content[] {
  const { weeks } = report;
  const top = Math.max(...weeks.map((w) => w.planned), 1);
  const logged = weeks.some((w) => w.foodLogDays > 0);
  const keyed = weeks.some((w) => w.keyPlanned > 0);
  return [
    ...sectionTitle(
      'Semana a semana',
      'A barra mostra o que estava planejado e quanto foi feito em cada semana.',
    ),
    weekGrid(weeks, [
      { label: 'Sessões', top: 30, cells: (week, colW) => sessionsCell(week, colW, top) },
      ...(keyed
        ? [
            {
              label: 'Sessões-chave',
              cells: (week: WeekMetrics, colW: number): TableCell =>
                week.keyPlanned > 0
                  ? dots(week.keyDone, week.keyPlanned, colW, 9, 4)
                  : { text: '-', color: COLOR.musgo, alignment: 'center', fontSize: 8 },
            },
          ]
        : []),
      ...(logged
        ? [
            {
              label: 'Dias com registro alimentar',
              cells: (week: WeekMetrics, colW: number): TableCell => ({
                stack: [
                  dots(week.foodLogDays, 7, colW, 6, 2.5),
                  {
                    text: `${week.foodLogDays} de 7`,
                    font: 'JetBrainsMono',
                    fontSize: 7.5,
                    color: COLOR.musgo,
                    alignment: 'center',
                    margin: [0, 4, 0, 0],
                  },
                ],
              }),
            },
          ]
        : []),
      {
        label: 'Check-in',
        cells: (week) =>
          week.checkIn
            ? {
                text: 'Respondido',
                fontSize: 8.5,
                bold: true,
                color: COLOR.petroleo,
                alignment: 'center',
              }
            : { text: 'Sem resposta', fontSize: 8, color: COLOR.musgo, alignment: 'center' },
      },
    ]),
    legend([
      [COLOR.pulso, 'Semana completa'],
      [COLOR.petroleo, 'Feitas'],
      [COLOR.musgoTenue, 'Planejadas'],
    ]),
  ];
}

const FEELINGS: readonly {
  label: string;
  value: (c: NonNullable<WeekMetrics['checkIn']>) => number | null;
}[] = [
  { label: 'Energia', value: (c) => c.energy },
  { label: 'Sono', value: (c) => c.sleep },
  { label: 'Tranquilidade', value: (c) => (typeof c.stress === 'number' ? 6 - c.stress : null) },
  { label: 'Motivação', value: (c) => c.motivation ?? null },
  { label: 'Corpo após a força', value: (c) => c.soreness },
];

const scoreColor = (score: number) =>
  score >= 4 ? COLOR.petroleo : score >= 3 ? COLOR.pulso : COLOR.coral;

function scoreCell(score: number | null, colW: number): TableCell {
  if (score === null) return { text: '-', color: COLOR.musgo, alignment: 'center', fontSize: 9 };
  const d = 22;
  return {
    stack: [
      {
        canvas: [
          {
            type: 'ellipse',
            x: colW / 2,
            y: d / 2,
            r1: d / 2,
            r2: d / 2,
            color: scoreColor(score),
          },
        ],
      },
      {
        text: String(score),
        font: 'JetBrainsMono',
        bold: true,
        fontSize: 9.5,
        color: score >= 3 && score < 4 ? COLOR.grafite : COLOR.branco,
        alignment: 'center',
        margin: [0, -(d / 2 + 6.5), 0, d / 2 - 6.5],
      },
    ],
  };
}

function feelingsSection(report: MonthlyReport): Content[] {
  const { weeks } = report;
  const rows = FEELINGS.map((feeling) => ({
    ...feeling,
    scores: weeks.map((w) => (w.checkIn ? feeling.value(w.checkIn) : null)),
  })).filter((row) => row.scores.some((s) => s !== null));
  if (rows.length === 0)
    return [
      ...sectionTitle('Como você se sentiu'),
      {
        text: 'Nenhum check-in respondido no mês. Eles ajudam a ajustar a semana ao seu momento.',
        fontSize: 9.5,
        color: COLOR.musgo,
      },
    ];
  const averages = rows.map((row) => {
    const values = row.scores.flatMap((s) => (s === null ? [] : [s]));
    return values.reduce((a, b) => a + b, 0) / values.length;
  });
  return [
    ...sectionTitle(
      'Como você se sentiu',
      'Das suas respostas no check-in. Escala de 1 a 5: quanto maior, melhor.',
    ),
    weekGrid(
      weeks,
      rows.map((row) => ({
        label: row.label,
        top: 5,
        cells: (week: WeekMetrics, colW: number) =>
          scoreCell(row.scores[weeks.indexOf(week)] ?? null, colW),
      })),
      {
        title: 'Média',
        width: 44,
        cells: averages.map((avg): TableCell => ({
          text: decimal(avg),
          font: 'JetBrainsMono',
          bold: true,
          fontSize: 10,
          color: avg >= 3 && avg < 4 ? COLOR.grafite : scoreColor(avg),
          alignment: 'center',
          margin: [0, 4, 0, 0],
        })),
      },
    ),
    legend([
      [COLOR.petroleo, 'Bem (4 e 5)'],
      [COLOR.pulso, 'Regular (3)'],
      [COLOR.coral, 'Pede atenção (1 e 2)'],
    ]),
  ];
}

function statsRow(stats: readonly (readonly [string, string, string?])[]): Content {
  return cardsRow(
    stats.map(([label, value, color]) => [
      capsCenter(label, COLOR.musgo),
      {
        text: value,
        font: 'JetBrainsMono',
        bold: true,
        fontSize: 15,
        color: color ?? COLOR.petroleo,
        alignment: 'center',
        margin: [0, 5, 0, 0],
      },
    ]),
    12,
  );
}

const CHART_H = 110;

function weightChart(weeks: readonly WeekMetrics[]): ContentStack {
  const slot = W / weeks.length;
  const points = weeks.flatMap((w, i) =>
    w.weightKg === null ? [] : [{ i, kg: w.weightKg, x: slot * (i + 0.5) }],
  );
  const values = points.map((p) => p.kg);
  const lo = Math.min(...values) - 0.6;
  const hi = Math.max(...values) + 0.6;
  const y = (kg: number) => 26 + ((hi - kg) / (hi - lo)) * (CHART_H - 40);
  const grid = [0, 0.5, 1].map((f): CanvasElement => ({
    type: 'line',
    x1: 0,
    y1: 26 + f * (CHART_H - 40),
    x2: W,
    y2: 26 + f * (CHART_H - 40),
    lineWidth: 0.5,
    lineColor: COLOR.musgoTenue,
    dash: { length: 2, space: 3 },
  }));
  const last = points.length - 1;
  return {
    stack: [
      ...points.map((p): Content => ({
        columns: [
          {
            width: 50,
            text: decimal(p.kg),
            font: 'JetBrainsMono',
            fontSize: 8.5,
            bold: true,
            color: COLOR.petroleo,
            alignment: 'center',
          },
        ],
        relativePosition: { x: p.x - 25, y: y(p.kg) - 19 },
      })),
      {
        canvas: [
          ...grid,
          {
            type: 'polyline',
            points: points.map((p) => ({ x: p.x, y: y(p.kg) })),
            lineWidth: 2,
            lineColor: COLOR.petroleo,
          },
          ...points.map((p, n): CanvasElement => ({
            type: 'ellipse',
            x: p.x,
            y: y(p.kg),
            r1: 4,
            r2: 4,
            color: n === last ? COLOR.pulso : COLOR.branco,
            lineColor: COLOR.petroleo,
            lineWidth: 1.5,
          })),
        ],
      },
      {
        columns: weeks.map((_, i) => ({
          width: slot,
          text: `SEM. ${i + 1}`,
          font: 'JetBrainsMono',
          fontSize: 7.5,
          color: COLOR.musgo,
          alignment: 'center',
        })),
        columnGap: 0,
        margin: [0, 4, 0, 0],
      },
    ],
  };
}

function weightSection(report: MonthlyReport): Content[] {
  if (!report.weight) return [];
  const delta = Math.round((report.weight.last - report.weight.first) * 10) / 10;
  return [
    ...sectionTitle(
      'Peso',
      'O peso varia de semana para semana; o que importa é a tendência ao longo dos meses.',
    ),
    statsRow([
      ['Início do mês', `${decimal(report.weight.first)} kg`],
      ['Fim do mês', `${decimal(report.weight.last)} kg`],
      ['Variação', `${delta > 0 ? '+' : ''}${decimal(delta)} kg`, COLOR.grafite],
    ]),
    { ...weightChart(report.weeks), margin: [0, 14, 0, 0] } as Content,
  ];
}

function photoCell(
  label: string,
  date: string,
  dataUri: string,
  width: number,
  now: boolean,
): ContentStack {
  return {
    stack: [
      { image: dataUri, fit: [width, 300], alignment: 'center' },
      {
        text: [
          { text: label.toUpperCase(), bold: true, color: now ? COLOR.petroleo : COLOR.musgo },
          { text: `  ${br(date)}`, color: COLOR.musgo },
        ],
        font: 'JetBrainsMono',
        fontSize: 7.5,
        characterSpacing: 0.5,
        alignment: 'center',
        margin: [0, 8, 0, 0],
      },
    ],
  };
}

function photosSection(pairs: readonly PhotoPair[]): Content[] {
  if (pairs.length === 0) return [];
  const inner = 12;
  const imageW = (W - 2 * inner - GAP) / 2;
  return [
    ...sectionTitle(
      'Sua evolução nas fotos',
      'A primeira foto e a mais recente, na mesma posição, lado a lado.',
    ),
    ...pairs.map((pair, i): Content => ({
      table: {
        widths: [W - 2 * inner],
        body: [
          [
            {
              stack: [
                caps(ANGLE_LABELS[pair.angle], COLOR.petroleo),
                {
                  columns: [
                    {
                      width: imageW,
                      ...photoCell(
                        'Início',
                        pair.before.takenOn,
                        pair.before.dataUri,
                        imageW,
                        false,
                      ),
                    },
                    {
                      width: imageW,
                      ...photoCell('Agora', pair.now.takenOn, pair.now.dataUri, imageW, true),
                    },
                  ],
                  columnGap: GAP,
                  margin: [0, 10, 0, 0],
                },
              ],
            },
          ],
        ],
      },
      layout: {
        fillColor: () => COLOR.nevoa,
        hLineWidth: () => 0,
        vLineWidth: () => 0,
        paddingLeft: () => inner,
        paddingRight: () => inner,
        paddingTop: () => inner,
        paddingBottom: () => inner,
      },
      margin: [0, i === 0 ? 0 : GAP, 0, 0],
    })),
    {
      text: 'Estas fotos aparecem só no seu relatório. Ninguém da equipe vê as imagens.',
      style: 'muted',
      margin: [0, 8, 0, 0],
    },
  ];
}

function raceSection(report: MonthlyReport): Content[] {
  if (!report.race) return [];
  const base = report.race.basedOn;
  const km = decimal(base.meters / 1000);
  return [
    ...sectionTitle(
      'Ritmo de prova estimado',
      `A partir do seu melhor treino de corrida do mês: ${km} km em ${formatDuration(base.seconds)}. É uma referência de ritmo, não uma meta.`,
    ),
    cardsRow(
      report.race.races.map((race) => {
        const perKm = race.seconds / (race.meters / 1000);
        return [
          capsCenter(race.label, COLOR.musgo),
          {
            text: formatDuration(race.seconds),
            font: 'JetBrainsMono',
            bold: true,
            fontSize: 13,
            color: COLOR.petroleo,
            alignment: 'center',
            margin: [0, 6, 0, 3],
          },
          {
            text: `${Math.floor(perKm / 60)}:${String(Math.round(perKm % 60)).padStart(2, '0')} /km`,
            font: 'JetBrainsMono',
            fontSize: 8.5,
            color: COLOR.musgo,
            alignment: 'center',
          },
        ];
      }),
      12,
    ),
  ];
}

function winsSection(report: MonthlyReport): Content[] {
  const wins = report.weeks.flatMap((week, i) =>
    week.checkIn?.win ? [{ week: i + 1, text: pdfText(week.checkIn.win) }] : [],
  );
  if (wins.length === 0) return [];
  return [
    ...sectionTitle('Conquistas que você contou'),
    {
      table: {
        widths: [3, '*'],
        body: wins.map((win): TableCell[] => [
          { text: '' },
          {
            stack: [
              caps(`Semana ${win.week}`, COLOR.musgo),
              { text: win.text, fontSize: 9.5, lineHeight: 1.35, margin: [0, 3, 0, 0] },
            ],
          },
        ]),
      },
      layout: {
        fillColor: (_row: number, _node: unknown, col: number) =>
          col === 0 ? COLOR.pulso : COLOR.nevoa,
        hLineWidth: (i: number, node) => (i === 0 || i === node.table.body.length ? 0 : 6),
        hLineColor: () => COLOR.branco,
        vLineWidth: () => 0,
        paddingLeft: (i: number) => (i === 0 ? 0 : 14),
        paddingRight: () => 14,
        paddingTop: () => 10,
        paddingBottom: () => 10,
      },
    },
  ];
}

export function monthlyReportPdf(
  report: MonthlyReport,
  photos: readonly PhotoPair[] = [],
): Promise<Buffer> {
  const first = report.weeks[0]?.weekStart ?? `${report.month}-01`;
  const last = addDays(report.weeks.at(-1)?.weekStart ?? first, 6);
  const name = report.fullName ?? report.firstName;
  const title = report.label.charAt(0).toUpperCase() + report.label.slice(1);
  const content: Content[] = [
    { text: 'Informações do aluno', style: 'h2', margin: [0, 0, 0, 8] },
    infoGrid(
      [infoRow('Nome', name ? pdfText(name) : '-'), infoRow('Mês', title)],
      [
        infoRow('Período', `${br(first)} a ${br(last)}`, true),
        infoRow('Semanas acompanhadas', String(report.weeks.length), true),
      ],
    ),
    ...sectionTitle(
      'Resumo do mês',
      `${report.firstName ? `${pdfText(report.firstName)}, este` : 'Este'} é o seu mês na MOVIVO. A comparação é sempre com você mesmo: somos melhores do que éramos ontem.`,
      4,
    ),
    summaryCards(report),
    ...photosSection(photos),
    ...weekSection(report),
    ...feelingsSection(report),
    ...weightSection(report),
    ...raceSection(report),
    ...winsSection(report),
    ...sectionTitle('Foco para o próximo mês', undefined, 22),
    guidelinesTable(
      report.focus.length > 0
        ? report.focus
        : ['Manter a rotina que está funcionando e responder aos check-ins da semana.'],
    ),
  ];
  return build(content, `Relatório de ${report.label}`);
}
