export interface AllergenFamily {
  label: string;
  triggers: readonly string[];
  foods: readonly string[];
  safeWithout: readonly string[];
  safe: readonly string[];
  plantVersionIsSafe: boolean;
}

const list = (names: string): string[] => names.split(',').map((name) => name.trim());

const DAIRY = {
  foods: list(`leite, lactose, laticinio, lacteo, lactea, caseina, caseinato, whey, soro do leite,
    queijo, queijinho, requeijao, ricota, cottage, mussarela, mucarela, mozarela, parmesao, provolone,
    gorgonzola, gouda, brie, burrata, catupiry, cream cheese, iogurte, coalhada, kefir, skyr, manteiga,
    ghee, margarina, nata, chantilly, chocolate, achocolatado, cappuccino, capuccino, brigadeiro, pudim,
    sorvete, milk shake, milkshake, estrogonofe, strogonoff, lasanha, pizza`),
  safe: [
    '(leite|bebida|queijo|iogurte|requeijao|manteiga|creme de leite) (de|a base de) (coco|amendoa|aveia|arroz|soja|castanha|avela|amendoim|macadamia|inhame|gergelim)',
    'manteiga de (cacau|karite)',
    '(couve|feijao|alface|abobora) manteiga',
    'caqui chocolate',
    'soja queijo tofu',
  ],
  plantVersionIsSafe: true,
};

const SEAFOOD = 'fruto do mar, marisco';
const SHELLFISH = `${SEAFOOD}, camarao, crustaceo, molusco, caranguejo, siri, lagosta, lagostim, lula,
  polvo, mexilhao, ostra`;
const FISH = `${SEAFOOD}, peixe, pescado, atum, sardinha, salmao, tilapia, bacalhau, merluza, pescada,
  pescadinha, abadejo, cacao, corvina, corimba, corimbata, dourada de agua doce, lambari, manjuba,
  pintado, porquinho, tucunare, truta, robalo, linguado, badejo, garoupa, tambaqui, pirarucu, surubim,
  anchova, aliche, arenque, cavala`;

export const ALLERGEN_FAMILIES: readonly AllergenFamily[] = [
  {
    ...DAIRY,
    label: 'leite',
    triggers: list(
      'leite, laticinio, lacteo, lactea, caseina, whey, aplv, queijo, iogurte, manteiga, requeijao',
    ),
    safeWithout: list('leite, laticinio, lacteo, queijo'),
  },
  {
    ...DAIRY,
    label: 'lactose',
    triggers: ['lactose'],
    safeWithout: list('lactose, leite, laticinio, lacteo, queijo'),
  },
  {
    label: 'amendoim',
    triggers: list('amendoim, pacoca, oleaginosa'),
    foods: list('amendoim, pacoca, pe de moleque, vatapa, oleaginosa'),
    safeWithout: ['amendoim'],
    safe: [],
    plantVersionIsSafe: false,
  },
  {
    label: 'glúten',
    triggers: list('gluten, celiaco, celiaca, trigo, cevada, centeio, malte'),
    foods:
      list(`gluten, trigo, cevada, centeio, malte, aveia, seitan, pao, paozinho, torrada, macarrao,
      miojo, espaguete, penne, talharim, nhoque, lasanha, yakisoba, biscoito, bolacha, bolo, pizza,
      pastel, coxinha, empada, esfirra, esfiha, kibe, quibe, tabule, croissant, panetone, granola,
      semolina, cuscuz marroquino, farinha de rosca, farinha lactea, empanado, empanada, nugget,
      a milanesa, cerveja, shoyu, cereal matinal`),
    safeWithout: list('gluten, trigo'),
    safe: [
      'pao de queijo',
      'fruta pao',
      'trigo sarraceno',
      '(farinha|castanha|amendoa|semente)( \\w+){0,4} torrada',
      '(macarrao|espaguete|penne) de (arroz|milho|lentilha|feijao|grao de bico|konjac)',
      '(biscoito|bolacha) (de )?(arroz|polvilho)',
    ],
    plantVersionIsSafe: false,
  },
  {
    label: 'ovo',
    triggers: list('ovo, gema, albumina, clara de ovo'),
    foods: list(`ovo, gema, albumina, clara em neve, clara batida, \\d+ clara, omelete, maionese,
      merengue, suspiro, gemada, quindim, pudim, quiche, pao de lo, pao de queijo, salpicao, bolo`),
    safeWithout: ['ovo'],
    safe: ['omelete de grao de bico'],
    plantVersionIsSafe: true,
  },
  {
    label: 'frutos do mar',
    triggers: list(SHELLFISH),
    foods: list(
      `${SHELLFISH}, vieira, vongole, sururu, berbigao, kani, surimi, paella, vatapa, acaraje, tacaca, cuxa`,
    ),
    safeWithout: list(`${SEAFOOD}, camarao`),
    safe: [],
    plantVersionIsSafe: true,
  },
  {
    label: 'peixe',
    triggers: list(FISH),
    foods: list(`${FISH}, sushi, sashimi, temaki, ceviche, kani, surimi`),
    safeWithout: ['peixe'],
    safe: [],
    plantVersionIsSafe: true,
  },
  {
    label: 'soja',
    triggers: list('soja, tofu, shoyu'),
    foods: list('soja, tofu, shoyu, misso, edamame, tempeh, teriyaki, yakisoba'),
    safeWithout: ['soja'],
    safe: [],
    plantVersionIsSafe: false,
  },
  {
    label: 'castanhas',
    triggers: list('castanha, noz, amendoa, avela, pistache, macadamia, nut, oleaginosa'),
    foods: list(
      'castanha, noz, amendoa, avela, pistache, macadamia, nut, oleaginosa, nutella, marzipa, vatapa',
    ),
    safeWithout: list('castanha, oleaginosa'),
    safe: ['noz moscada'],
    plantVersionIsSafe: false,
  },
];
