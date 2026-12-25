import { fold } from '../tasks/common';
import { allergenInName } from './allergens';

export interface ClassifiedFood {
  name: string;
  category: string;
}

type Rule = (food: ClassifiedFood) => boolean;

const list = (names: string): string[] => names.split(',').map((name) => name.trim());

const PORK = list(`porco, suino, suina, lombo, pernil, bisteca, bacon, presunto, apresuntado,
  linguica, salsicha, mortadela, salame, toucinho, torresmo, paio, chourico, feijoada`);
const MEAT = [
  ...PORK,
  ...list(`carne, bovino, bovina, boi, vaca, frango, galinha, peru, chester, pato, costela,
    hamburguer, quibe, kibe, almondega, almondegas, bife, patinho, alcatra, picanha, maminha, acem,
    musculo, coxao, figado, bucho, cupim, charque, nugget, nuggets, coxinha, estrogonofe,
    strogonoff, rabada`),
];
const ALCOHOL = list('cerveja, vinho, cachaca, aguardente, licor, chopp');
const FISH_WITHOUT_SCALES = list('cacao, pintado, bagre, surubim, tubarao');
const PLANT_BASED =
  /\b(vegetal|vegetais|vegano|vegana|(carne|hamburguer) de (soja|grao|lentilha))\b/;
const FROM_THE_ANIMAL = /\b(leite|queijo|ovo|clara|gema)s?,? de (vaca|bufala|galinha)\b/g;
const ANIMAL_CATEGORIES = ['Carnes e derivados', 'Pescados'];

const named =
  (terms: readonly string[]): Rule =>
  ({ name }) => {
    const text = fold(name).replaceAll(FROM_THE_ANIMAL, '$1');
    return !PLANT_BASED.test(text) && terms.some((term) => new RegExp(`\\b${term}\\b`).test(text));
  };
const contains = (allergens: readonly string[]): Rule => {
  const inName = allergenInName(allergens);
  return ({ name }) => inName(name);
};
const anyOf =
  (...rules: Rule[]): Rule =>
  (food) =>
    rules.some((rule) => rule(food));

const animalFlesh = anyOf(
  ({ category }) => ANIMAL_CATEGORIES.some((animal) => category.startsWith(animal)),
  named(MEAT),
  contains(['peixe', 'camarao']),
);

const RESTRICTIONS: Readonly<Record<string, Rule>> = {
  VEGETARIAN: animalFlesh,
  VEGAN: anyOf(animalFlesh, contains(['leite', 'ovo']), named(['mel', 'gelatina'])),
  LACTOSE_FREE: contains(['lactose']),
  GLUTEN_FREE: contains(['gluten']),
  HALAL: named([...PORK, ...ALCOHOL]),
  KOSHER: anyOf(named([...PORK, ...FISH_WITHOUT_SCALES]), contains(['camarao'])),
};

export function breaksRestriction(restriction: string, food: ClassifiedFood): boolean {
  return RESTRICTIONS[restriction]?.(food) ?? false;
}
