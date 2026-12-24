const MINUTE_MS = 60_000;
const BRASILIA_OFFSET = '-03:00';

export const REALISTIC_NOW = new Date('2026-12-17T01:30:00.000Z');
export const REALISTIC_TIMEZONE = 'America/Sao_Paulo';
export const REALISTIC_LOCAL_TODAY = '2026-12-16';

type Speaker = 'student' | 'coach';

export interface ScriptLine {
  from: Speaker;
  localTime: string;
  text: string;
}

export interface ConversationTurn {
  from: Speaker;
  at: string;
  agoMinutes: number;
  text: string;
}

function script(firstName: string): ScriptLine[] {
  return [
    {
      from: 'student',
      localTime: '2026-12-14T07:12',
      text: 'Bom dia! Fiz o intervalado hoje cedo, 6x800 m. Os primeiros saíram a 4:45/km e os dois últimos a 4:58. Senti o joelho direito um pouco no fim, tipo 2 de 10.',
    },
    {
      from: 'coach',
      localTime: '2026-12-14T07:14',
      text: `Bom dia, ${firstName}! Que treino bom: 6 tiros de 800 m com os primeiros em 4:45/km mostram que o seu ritmo de limiar evoluiu desde o teste de 5 km em 24:10 do dia 18/11/2026. A queda para 4:58 nos dois últimos é esperada no fim da série, ainda mais com 90 s de trote na recuperação. Sobre o joelho direito: dor 2 de 10 no fim, sem travar o movimento, é sinal para acompanhar, não para parar. Nas próximas 24 h, repare se aparece ao descer escada ou ao agachar. Se passar de 3 ou inchar, me avise na hora que ajustamos o volume de sábado. Hoje à noite vale 10 min de mobilidade de quadril e o fortalecimento de glúteo médio que a fisioterapeuta passou.`,
    },
    {
      from: 'student',
      localTime: '2026-12-14T12:40',
      text: 'Almocei arroz branco, feijão, frango grelhado e salada. Uns 150 g de frango.',
    },
    {
      from: 'coach',
      localTime: '2026-12-14T12:41',
      text: 'Anotado no almoço: arroz branco (4 colheres de sopa, cerca de 100 g), feijão carioca (1 concha, 86 g), frango grelhado (150 g) e salada à vontade. Deu perto de 520 kcal e 46 g de proteína, dentro do que o almoço de hoje pedia (500 a 560 kcal). Para fechar a proteína do dia, o lanche da tarde com iogurte sem lactose e whey cobre os 25 g que faltam.',
    },
    {
      from: 'student',
      localTime: '2026-12-14T19:05',
      text: 'Posso trocar o jantar de hoje por uma tapioca? Tô sem tempo de cozinhar',
    },
    {
      from: 'coach',
      localTime: '2026-12-14T19:07',
      text: 'Pode sim. Para ficar parecido com o jantar do seu plano (cerca de 550 kcal e 35 g de proteína), faça 2 tapiocas médias (60 g de goma cada) recheadas com 2 ovos mexidos e 40 g de queijo minas frescal sem lactose, com 1 tomate picado por cima. Dá aproximadamente 540 kcal e 31 g de proteína. Para chegar nos 35 g, complete com 1 copo de leite sem lactose (200 ml). Como amanhã você tem força de membros inferiores, o carboidrato da goma ajuda a recuperar os tiros de hoje e você chega abastecido para a sessão.',
    },
    {
      from: 'student',
      localTime: '2026-12-15T06:20',
      text: 'Acordei com o joelho tranquilo. Dormi só 6h hoje, trabalho tá puxado',
    },
    {
      from: 'coach',
      localTime: '2026-12-15T06:22',
      text: 'Ótimo saber que o joelho amanheceu tranquilo, isso mostra que foi uma resposta normal ao volume dos tiros. Com 6 h de sono e semana pesada no trabalho, hoje mantemos a força de membros inferiores, mas com 1 série a menos no agachamento búlgaro e RIR 3 em vez de 2. A técnica fica igual, só sobra mais margem. Se à tarde bater muita fadiga, me fala que trocamos por mobilidade e a força vai para sexta.',
    },
    {
      from: 'student',
      localTime: '2026-12-15T18:30',
      text: 'Treino feito. Búlgaro com 12 kg, 3x10, e o terra romeno com 40 kg. Zero dor',
    },
    {
      from: 'coach',
      localTime: '2026-12-15T18:31',
      text: 'Treino de força anotado: agachamento búlgaro 3x10 com 12 kg em cada mão, terra romeno com 40 kg e zero dor no joelho. Excelente sinal, porque o búlgaro é justamente o exercício que mais pede estabilidade do joelho direito. Na próxima sessão dá para testar 14 kg na primeira série, se o RIR de hoje ficou mesmo em 3.',
    },
    {
      from: 'student',
      localTime: '2026-12-15T21:10',
      text: 'Ficou em 3 sim. Uma dúvida: no sábado é longão de 16 km, o que eu como antes? Vou sair às 6h',
    },
    {
      from: 'coach',
      localTime: '2026-12-15T21:12',
      text: 'Boa pergunta, porque o longão de sábado é o primeiro ensaio de abastecimento para a meia de 11/04/2027. Saindo às 6h, coma entre 4h45 e 5h: 2 fatias de pão de forma com 1 colher de sopa de mel e 1 banana, mais 200 ml de café com leite sem lactose. Isso dá cerca de 75 g de carboidrato, com pouca fibra e pouca gordura, para não pesar no estômago. Durante o percurso, a partir do km 6, teste 1 gel de 25 g de carboidrato a cada 40 min com água. É o primeiro passo do plano da prova (meta de 45 g por hora), então anote como o estômago reagiu. Depois, em até 1 h, faça o café da manhã do plano com ovos e tapioca para repor glicogênio e proteína.',
    },
    {
      from: 'student',
      localTime: '2026-12-16T07:00',
      text: 'Hoje é descanso né? Tô com vontade de ir no HYROX da academia',
    },
    {
      from: 'coach',
      localTime: '2026-12-16T07:02',
      text: 'Hoje é dia de descanso no seu plano, sim. Entendo a vontade, mas a quarta está livre de propósito: você vem de tiros na segunda e força ontem, e a simulação de HYROX de quinta é sessão-chave, com wall balls e sled push que exigem muito do joelho. Se quiser se mexer, uma caminhada de 30 min ou 20 min de bicicleta bem leve ajudam a recuperar sem roubar energia de amanhã. Assim você chega com tudo na quinta.',
    },
    {
      from: 'student',
      localTime: '2026-12-16T10:15',
      text: 'Beleza. Comi pão de queijo no lanche da manhã, uns 3 pequenos',
    },
    {
      from: 'coach',
      localTime: '2026-12-16T10:16',
      text: 'Anotei no lanche da manhã: 3 pães de queijo pequenos (cerca de 60 g), perto de 200 kcal e 3 g de proteína. Ficou abaixo da proteína dessa refeição (a meta era 15 g), então no almoço vale caprichar no frango ou na carne, uns 30 g a mais que o habitual.',
    },
    {
      from: 'student',
      localTime: '2026-12-16T19:40',
      text: 'Pesei hoje: 62,4 kg. Semana passada tava 63,1',
    },
    {
      from: 'coach',
      localTime: '2026-12-16T19:41',
      text: 'Peso anotado: 62,4 kg hoje, 0,7 kg a menos que na semana passada (63,1 kg em 09/12/2026). É um ritmo bom para a recomposição, dentro da faixa de 0,25% a 1% por semana, e sem perder desempenho: os tiros de segunda foram os mais rápidos do ciclo. A cintura também caiu 1 cm desde a última medida. Mantemos as metas de calorias como estão e olhamos de novo na pesagem de 23/12/2026, que é a próxima quarta.',
    },
    {
      from: 'student',
      localTime: '2026-12-16T22:20',
      text: 'Amanhã é o HYROX simulado? Que horas é melhor fazer, de manhã ou à noite?',
    },
    {
      from: 'coach',
      localTime: '2026-12-16T22:21',
      text: 'Isso, amanhã, quinta, 17/12/2026, é a simulação de HYROX com corrida comprometida: 4 blocos de 1 km de corrida seguidos de estação (wall balls, sled push, burpee broad jump e remo). Pela sua disponibilidade, o melhor é de manhã, antes do trabalho, porque a sessão pede energia e você dorme melhor quando à noite fica só o leve. Faça o café da manhã do plano 1h30 antes e leve uma garrafa de 500 ml com água. Se o joelho incomodar no sled push, reduza a carga em 20% e mantenha o ritmo da corrida em 5:30/km.',
    },
  ];
}

export function realisticTurn(line: ScriptLine): ConversationTurn {
  const at = new Date(`${line.localTime}:00.000${BRASILIA_OFFSET}`);
  return {
    from: line.from,
    at: at.toISOString(),
    agoMinutes: Math.round((REALISTIC_NOW.getTime() - at.getTime()) / MINUTE_MS),
    text: line.text,
  };
}

export function realisticConversation(firstName: string): ConversationTurn[] {
  return script(firstName).map(realisticTurn);
}
