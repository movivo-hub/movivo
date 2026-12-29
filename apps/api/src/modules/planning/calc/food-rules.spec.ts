import { describe, expect, it } from 'vitest';

import { breaksRestriction } from './food-rules';

const food = (name: string, category: string) => ({ name, category });
const PORK = food('Porco, lombo, assado', 'Carnes e derivados');
const BEEF = food('Carne, bovina, patinho, sem gordura, grelhado', 'Carnes e derivados');
const FISH = food('Merluza, filé, assado', 'Pescados e frutos do mar');
const CRAB = food('Caranguejo, cozido', 'Pescados e frutos do mar');
const SHARK = food('Cação, posta, cozida', 'Pescados e frutos do mar');
const MILK = food('Leite, de vaca, integral', 'Leite e derivados');
const EGG = food('Ovo, de galinha, inteiro, cozido/10minutos', 'Ovos e derivados');
const BEANS = food('Feijão, carioca, cozido', 'Leguminosas e derivados');
const TOAST = food('Torrada', 'Cereais e derivados');
const SOY_BREAD = food('Pão, de soja', 'Cereais e derivados');
const HONEY = food('Mel, de abelha', 'Produtos açucarados');
const PLANT_BURGER = food('Hambúrguer vegetal', 'Estimados pelo agente');
const SOY_MEAT = food('Carne de soja', 'Estimados pelo agente');
const STROGANOFF = food('Estrogonofe de carne', 'Alimentos preparados');
const EVERYTHING = [
  PORK,
  BEEF,
  FISH,
  CRAB,
  SHARK,
  MILK,
  EGG,
  BEANS,
  TOAST,
  SOY_BREAD,
  HONEY,
  PLANT_BURGER,
  SOY_MEAT,
  STROGANOFF,
];
const allowed = (restriction: string) =>
  EVERYTHING.filter((item) => !breaksRestriction(restriction, item));

describe('breaksRestriction', () => {
  it('vegetariano não recebe nenhuma carne nem peixe, e mantém leite, ovo e proteína vegetal', () => {
    expect(allowed('VEGETARIAN')).toEqual([
      MILK,
      EGG,
      BEANS,
      TOAST,
      SOY_BREAD,
      HONEY,
      PLANT_BURGER,
      SOY_MEAT,
    ]);
  });

  it('vegano também fica sem leite, ovo e mel', () => {
    expect(allowed('VEGAN')).toEqual([BEANS, TOAST, SOY_BREAD, PLANT_BURGER, SOY_MEAT]);
  });

  it('halal e kosher ficam sem porco; kosher também sem crustáceo e peixe de couro', () => {
    expect(allowed('HALAL')).toEqual(EVERYTHING.filter((item) => item !== PORK));
    expect(allowed('KOSHER')).toEqual(
      EVERYTHING.filter((item) => ![PORK, CRAB, SHARK].includes(item)),
    );
  });

  it('sem glúten recusa torrada e pão de soja; sem lactose recusa leite', () => {
    expect(allowed('GLUTEN_FREE')).not.toContain(TOAST);
    expect(allowed('GLUTEN_FREE')).not.toContain(SOY_BREAD);
    expect(allowed('GLUTEN_FREE')).toContain(BEANS);
    expect(allowed('LACTOSE_FREE')).toEqual(
      EVERYTHING.filter((item) => ![MILK, STROGANOFF].includes(item)),
    );
  });

  it('restrição desconhecida não tira nada', () => {
    expect(allowed('OTHER')).toEqual(EVERYTHING);
  });
});
