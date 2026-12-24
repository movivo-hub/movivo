import { describe, expect, it } from 'vitest';

import {
  asksForSwap,
  declinesSwap,
  reportsDoneSwap,
  statedScopeOf,
  swapScopeOf,
} from './swap-scope';

describe('alcance da troca de exercício', () => {
  it.each([
    ['só hoje', 'NEXT_SESSION'],
    ['Só no próximo treino, por favor', 'NEXT_SESSION'],
    ['somente hoje', 'NEXT_SESSION'],
    ['só dessa vez', 'NEXT_SESSION'],
    ['quero no protocolo', 'PLAN'],
    ['pode trocar pra sempre', 'PLAN'],
    ['no meu plano todo', 'PLAN'],
    ['daqui pra frente', 'PLAN'],
    ['só para o treino de hoje', 'NEXT_SESSION'],
    ['atualiza o meu protocolo', 'PLAN'],
  ] as const)('"%s" → %s', (text, expected) => {
    expect(swapScopeOf(text)).toBe(expected);
  });

  it('o alcance do plano precisa valer na mensagem inteira, não só no recorte', () => {
    expect(statedScopeOf('troca no plano todo')).toBe('PLAN');
    expect(statedScopeOf('no plano todo', 'não quero no plano todo, só hoje')).toBeNull();
    expect(statedScopeOf('só hoje', 'troca o supino só hoje')).toBe('NEXT_SESSION');
  });

  it('respostas curtas só valem quando respondem à pergunta de alcance', () => {
    expect(swapScopeOf('hoje')).toBeNull();
    expect(swapScopeOf('hoje', true)).toBe('NEXT_SESSION');
    expect(swapScopeOf('protocolo', true)).toBe('PLAN');
    expect(swapScopeOf('sempre', true)).toBe('PLAN');
    expect(swapScopeOf('Trocar protocolo', true)).toBe('PLAN');
    expect(swapScopeOf('pode mudar no plano', true)).toBe('PLAN');
  });

  it('número solto não confirma a troca (a pergunta não oferece opções numeradas)', () => {
    expect(swapScopeOf('2', true)).toBeNull();
    expect(swapScopeOf('1', true)).toBeNull();
  });

  it('mensagem ambígua ou de outro assunto não decide o alcance', () => {
    expect(swapScopeOf('só hoje ou no protocolo?', true)).toBeNull();
    expect(swapScopeOf('quanto de proteína eu devo comer?', true)).toBeNull();
    expect(swapScopeOf('amanhã não consigo treinar, passa pra sábado', true)).toBeNull();
    expect(swapScopeOf('hoje mesmo, por favor', true)).toBe('NEXT_SESSION');
    expect(swapScopeOf('oi')).toBeNull();
  });

  it('reconhece quando o aluno desiste', () => {
    expect(declinesSwap('não, deixa')).toBe(true);
    expect(declinesSwap('Melhor não')).toBe(true);
    expect(declinesSwap('só hoje')).toBe(false);
  });
});

describe('mensagens da bateria 2 sobre a troca', () => {
  it('ficar com o exercício que já tem encerra a oferta', () => {
    expect(declinesSwap('vou optar pelo terra romeno mesmo')).toBe(true);
    expect(declinesSwap('prefiro manter como está')).toBe(true);
    expect(declinesSwap('pode trocar no protocolo')).toBe(false);
  });

  it('relato de troca já feita no treino não é pedido de troca', () => {
    expect(reportsDoneSwap('Okk, fiz cadeira flexora unilateral no lugar dessa')).toBe(true);
    expect(reportsDoneSwap('Eu tbm fiz a troca do leg 45 pelo horizontal')).toBe(true);
    expect(reportsDoneSwap('posso trocar o leg 45 pelo horizontal?')).toBe(false);
  });

  it('pergunta de técnica não é pedido de troca', () => {
    expect(asksForSwap('como progredir na barra fixa com peso?')).toBe(false);
    expect(asksForSwap('pode trocar o afundo?')).toBe(true);
  });
});
