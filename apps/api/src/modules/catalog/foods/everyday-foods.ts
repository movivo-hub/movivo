import { searchName } from './food-totals';

const names = (list: string): string[] => list.split(',').map((name) => name.trim());

const EVERYDAY_FOODS: readonly string[] = [
  ...names(`arroz tipo 1 cozido, arroz integral cozido, macarrao de trigo cozido, pao trigo frances,
    pao de forma tradicional, pao trigo forma integral, pao aveia forma, aveia flocos crua, torrada,
    torrada pao frances, milho verde enlatado drenado, cereal matinal milho,
    cuscuz de milho cozido com sal, polenta pre cozida`),
  ...names(`frango peito sem pele grelhado, frango peito sem pele cozido,
    frango sobrecoxa sem pele assada, frango coxa sem pele cozida, frango inteiro sem pele assado,
    carne bovina patinho sem gordura grelhado, carne bovina acem moido cozido,
    carne bovina acem sem gordura cozido, carne bovina coxao mole sem gordura cozido,
    carne bovina miolo de alcatra sem gordura grelhado, carne bovina musculo sem gordura cozido,
    carne bovina paleta sem gordura cozida, carne bovina lagarto cozido,
    carne bovina contra file sem gordura grelhado, carne bovina file mingnon sem gordura grelhado,
    porco lombo assado`),
  ...names(`tilapia file grelhado, merluza file assado, sardinha assada, sardinha conserva em oleo,
    atum conserva em oleo, salmao sem pele fresco grelhado, salmao file com pele fresco grelhado`),
  ...names(`feijao carioca cozido, feijao preto cozido, feijao fradinho cozido, lentilha cozida,
    grao de bico cozido, ervilha enlatada drenada, soja queijo tofu, amendoim torrado salgado`),
  ...names(`leite de vaca integral, leite de vaca desnatado uht, iogurte natural,
    iogurte natural desnatado, queijo mozarela, queijo minas frescal, queijo ricota,
    queijo requeijao cremoso, queijo prato, queijo parmesao`),
  ...names(`ovo de galinha inteiro cozido 10minutos, ovo mexido, ovo de galinha mexido,
    ovo de galinha clara cozida 10minutos`),
  ...names(`banana prata crua, banana nanica crua, banana maca crua, maca fuji com casca crua,
    mamao papaia cru, mamao formosa cru, laranja pera crua, melancia crua, melao cru, abacaxi cru,
    manga palmer crua, manga tommy atkins crua, morango cru, uva italia crua, uva rubi crua,
    goiaba vermelha com casca crua, pera williams crua, tangerina ponca crua, abacate cru, kiwi cru,
    ameixa crua, pessego aurora cru, maracuja cru, acai polpa congelada, limao tahiti cru`),
  ...names(`batata inglesa cozida, batata doce cozida, mandioca cozida, batata baroa cozida,
    cara cozido, pao de queijo assado, alface crespa crua, alface lisa crua, alface americana crua,
    tomate com semente cru, tomate salada, cenoura crua, cenoura cozida, brocolis cozido,
    beterraba cozida, beterraba crua, abobrinha italiana cozida, abobrinha italiana refogada,
    abobora cabotian cozida, abobora moranga refogada, chuchu cozido, couve manteiga refogada,
    couve manteiga crua, couve flor cozida, pepino cru, rucula crua, agriao cru,
    repolho branco cru, repolho roxo cru, espinafre nova zelandia refogado, berinjela cozida,
    pimentao verde cru, acelga crua, cebola crua`),
  ...names(`castanha do brasil crua, castanha de caju torrada salgada, noz crua,
    amendoa torrada salgada, linhaca semente, gergelim semente`),
  ...names(
    'azeite de oliva extra virgem, oleo de soja, oleo de canola, manteiga com sal, margarina',
  ),
];

const RANK = new Map(EVERYDAY_FOODS.map((name, index) => [name, index]));

export function everydayRank(name: string): number {
  return RANK.get(searchName(name)) ?? Number.MAX_SAFE_INTEGER;
}

export function isEverydayFood(name: string): boolean {
  return RANK.has(searchName(name));
}
