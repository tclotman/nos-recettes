// Built-in knowledge about common ingredients: which aisle they are in, whether they are
// a cupboard staple (*), and whether they contain meat or fish (!). "a=b" declares b as a synonym of a.
import { toSlug } from './text.js';

export const AISLES = {
  produce: 'Fruits et légumes',
  meat: 'Boucherie',
  fish: 'Poissonnerie',
  dairy: 'Crèmerie et œufs',
  bakery: 'Boulangerie',
  dry: 'Pâtes, riz et légumes secs',
  canned: 'Conserves et sauces',
  baking: 'Farine, sucre et pâtisserie',
  spices: 'Épices et condiments',
  frozen: 'Surgelés',
  drinks: 'Boissons',
  other: 'Divers',
};

const SOURCE = {
  produce: `ail, oignon, oignon rouge, oignon nouveau=jeune oignon=cébette, échalote, carotte, pomme de terre=patate=pulpe de pomme de terre, patate douce=purée de patate douce, tomate,
    tomate cerise, courgette, aubergine, poivron, poivron rouge, concombre, potiron, potimarron, butternut=courge butternut, courge, poireau=vert de poireau=blanc de poireau,
    céleri, céleri-rave, panais, navet, betterave, radis, chicon=endive, épinard, chou, chou-fleur=feuille et côte du chou-fleur, chou rouge, chou frisé=kale, chou de Bruxelles,
    brocoli, asperge, haricot vert, petit pois frais, fenouil, artichaut, champignon=champignon de Paris, salade=laitue=salade verte, roquette, mâche, cresson, avocat, maïs frais,
    gingembre, persil, basilic, coriandre, ciboulette, menthe, thym frais, romarin, aneth, citron=citron jaune, citron vert, orange, pomme, poire, banane,
    fraise, framboise, myrtille, cerise, rhubarbe, pêche, abricot, prune, raisin, kiwi, mangue, ananas, melon, piment, tofu, germe de soja=pousse de soja, jus de citron, zeste de citron,
    jus de citron vert, zeste de citron vert, oignon blanc=oignon jaune, champignon noir, crudité, herbe fraîche, grenade, sucrine, nectarine, pastèque, poivron jaune, piment vert, piment rouge, cresson, pesto de basilic,
    tofu fumé, tofu soyeux, salade iceberg, jeune pousse, asperge verte=asperge blanche, échalion, sauge`,
  meat: `poulet, blanc de poulet=filet de poulet, cuisse de poulet, dinde, bœuf, haché=viande hachée, haché de bœuf=bœuf haché, steak, porc, filet de porc, saucisse, chorizo,
    lardon=lardon fumé, lard=bacon, jambon=jambon blanc, veau, agneau, canard, merguez, boudin, pancetta, prosciutto, bresaola, jambon cru=jambon ibérique, lard fumé, chair à saucisse`,
  fish: `saumon, saumon fumé, cabillaud, thon frais, truite, crevette, moule, scampi, calamar, anchois, dorade, lieu noir, poisson blanc`,
  dairy: `œuf, lait=lait écrémé=lait entier, beurre, crème liquide=crème, crème fraîche=crème épaisse, yaourt=yaourt grec=yaourt à la grecque=yaourt nature, fromage râpé, emmental, gruyère, comté, parmesan, mozzarella=mozzarella di bufala, feta, ricotta,
    mascarpone, chèvre=fromage de chèvre=bûche de chèvre, halloumi, cheddar, gouda, fromage frais, pâte feuilletée, pâte brisée, pâte à pizza, blanc d'œuf, jaune d'œuf, lait végétal=lait d'avoine=lait de soja=boisson végétale, burrata, stracciatella, reblochon, raclette=fromage à raclette, camembert, gorgonzola=bleu, cottage cheese, boursin=fromage ail et fines herbes=boursin ail et fines herbes,
    skyr, skyr végétal, fromage blanc, yaourt végétal, crème végétale, beurre végétal=margarine, fromage végétal, jambon végétal, ghee`,
  bakery: `pain, baguette, pain de mie, wrap=tortilla=tortilla de blé=galette de blé, pita=pain pita, burger bun=pain burger, chapelure=chapelure panko=panko, pain de campagne, pain grillé`,
  dry: `pâtes=pâte, spaghetti, penne, tagliatelle, lasagne=feuille de lasagne, orzo, gnocchi, riz, riz arborio=riz à risotto, riz basmati, quinoa, boulgour, couscous=semoule,
    lentille, lentille corail, lentille verte, pois chiche sec, polenta, nouille, nouille de riz, flocon d'avoine, noix, noix de cajou, amande, noisette, pignon de pin, cacahuète=cacahuète grillée, graine de courge, pistache, datte, protéine de soja=protéine de soja texturée=soja texturé, coquillette, rigatoni, conchiglie, fregola, couscous perlé, perle de blé,
    nouille soba, nouille udon=udon, vermicelle=vermicelle de haricot mungo, feuille de riz=galette de riz, graine de chia=chia, riz cuit, quinoa cuit, chips de banane, amande effilée, noix de cajou grillée, maïs à éclater, corn flakes, quinoa soufflé, graine de pavot, lentille cuite=lentille en boîte`,
  canned: `tomate pelée, tomate concassée=pulpe de tomate=concassé de tomate, passata=coulis de tomate=passata de tomate=coulis, concentré de tomate=double concentré de tomate, sauce tomate=sauce tomate au basilic, pois chiche, jus de pois chiche=jus des pois chiches, haricot rouge, haricot blanc, maïs, thon, olive=olive noire=olive verte,
    câpre, lait de coco, pesto, cornichon, tahini=tahin, houmous, beurre de cacahuète=purée de cacahuète, purée de noisette, purée d'amande, tomate séchée, crème de coco, pesto rosso, pickles d'oignon rouge, bouillon de légume=cube de bouillon=cube de bouillon de légume=bouillon=bouillon de légume en poudre, bouillon de volaille!, bouillon de poulet!, bouillon de bœuf!`,
  baking: `farine*, sucre*, sucre glace, cassonade=sucre roux, levure=levure chimique=poudre à lever, levure de boulanger=levure sèche de boulanger, fécule de maïs=maïzena, chocolat noir, chocolat, chocolat au lait, chocolat blanc, cacao=cacao en poudre, sucre vanillé,
    vanille, miel, sirop d'érable, poudre d'amande, bicarbonate=bicarbonate de soude, gélatine!, spéculoos, confiture, fécule de pomme de terre, sirop d'agave, sirop de glucose, sirop de yacon, huile de coco, farine de coco, poudre de noisette, pépite de chocolat, pâte à tartiner=pâte à tartiner cacao-noisette, extrait de vanille=arôme de vanille,
    compote de pomme=compote=compote pomme-vanille, protéine en poudre=whey=whey vanille=protéine végétale en poudre, sucre blanc=sucre en poudre=sucre blond, café soluble`,
  spices: `sel*=gros sel, poivre*=poivre noir=poivre blanc, sel et poivre*, fleur de sel*, huile d'olive*, huile*=huile végétale=huile de tournesol=huile neutre=huile de cuisson=huile de friture, huile de sésame, huile pimentée, huile de noisette, huile de colza, vinaigre*, vinaigre de cidre*, vinaigre de riz, vinaigre de xérès, crème de balsamique=crème de vinaigre balsamique, vinaigre balsamique*, moutarde*, moutarde au miel, sauce au yaourt, sauce aigre-douce, sauce soja, sauce soja foncée, sauce soja sucrée, sauce teriyaki, sauce huître!, sauce poisson=nuoc mam!, sriracha, gochujang, harissa, miso=miso blanc, sauce barbecue, moutarde à l'ancienne, curry=curry en poudre=curry madras=curry jaune, pâte de curry=pâte de curry rouge, curcuma, cumin=cumin en poudre=cumin en graines, épice=autre épice,
    paprika, paprika fumé, cannelle=cannelle de Ceylan, muscade=noix de muscade, thym=thym séché, laurier=feuille de laurier, origan=origan séché, herbe de Provence, piment en poudre, garam masala, coriandre en poudre=coriandre moulue, graine de sésame=sésame=sésame noir=graine de sésame noir, ail en poudre=ail semoule, oignon en poudre=oignon séché=oignon déshydraté, piment en flocon, piment d'Espelette, piment fumé, piment doux=paprika doux,
    gingembre en poudre=gingembre moulu, romarin séché, menthe séchée, persillade, sumac, zaatar, levure maltée=levure nutritionnelle, épice cajun, épice tex mex=assaisonnement pour tacos, herbe italienne=herbe à l'italienne, herbe séchée=herbe méditerranéenne séchée, sel aux herbes, sel kala namak, mayonnaise=mayonnaise végétale, ketchup, tabasco`,
  frozen: `petit pois, épinard surgelé, fruit rouge, glace, edamame`,
  drinks: `eau*=eau de cuisson des pâtes=eau de cuisson, cognac, espresso=café, vin blanc, vin rouge, bière=bière brune=bière brune type stout, jus d'orange, thé`,
};

const CATALOG = new Map();
for (const [aisle, list] of Object.entries(SOURCE)) {
  for (const entry of list.split(',').map((part) => part.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
    const [first, ...synonyms] = entry.split('=');
    const staple = entry.includes('*');
    const meat = entry.includes('!') || aisle === 'meat' || aisle === 'fish';
    const name = first.replace(/[*!]/g, '');
    const value = { id: toSlug(name), name, aisle, staple, meat };
    for (const label of [name, ...synonyms]) CATALOG.set(toSlug(label), value);
  }
}

// Words that describe how an ingredient looks or is prepared, without making it another product to buy.
const DESCRIPTORS = new Set('frais fraich rap hach cuit cru entier nature mur bien petit gros grand moyen ferme mi extra emiett concass effil torrefi emond decortiqu ecoss surgel tied chaud froid mou epai leger alleg liquid fluid eminc cisel denoyaut finement fraichement fin beau bel ancien melang vari vierg patissier bio plat ordinair maison sal clair brun cremeux dou non sucr fondu moulu sec grill croustillant bouillant deshydrat larg thai dur mollet degraiss votre caill'
  .split(' ').flatMap((stem) => ['', 'e', 'ee', 's', 'es', 'ees', 'x', 'le', 'ne', 'se', 'he', 'he', 'te', 'ere', 'use', 'ce'].map((end) => toSlug(stem + end))));
const CONTAINERS = /^(?:(?:petite?|grosse?|grande?)-)?(?:tranche|feuille|bloc|boule|bille|tete|gousse|bouquet|poignee|bocal|pot|tablette|quartier|copeau|fleurette|cerneau|allumette|carre|morceau|grain|nid|louche|pincee|brin|botte|dose|jeune-pousse)-(?:de|d|du)-(.+)$/;
const TAILS = /-(?:en-des?|en-boite|en-conserve|cuite?-au-four|a-l-huile|au-naturel|a-chair-ferme|sans-sucre-ajoute|non-traite|non-sale|non-sucre|noir-du-moulin|au-choix?|riche-en-fibre|a-\d+|\d+(?:-mg)?)$/;

function* trimmed(slug) {
  yield slug;
  let words = slug.split('-');
  // Remove describing words one by one from the end, then from the start, then everywhere.
  while (words.length > 1 && DESCRIPTORS.has(words.at(-1))) { words = words.slice(0, -1); yield words.join('-'); }
  while (words.length > 1 && DESCRIPTORS.has(words[0])) { words = words.slice(1); yield words.join('-'); }
  const kept = words.filter((word) => !DESCRIPTORS.has(word));
  if (kept.length && kept.length < words.length) yield kept.join('-');
}

/** Shorter readings of a name, most precise first: "belles-tomate-fraiche" -> "tomate". */
function* readings(slug) {
  // "miel ou sirop d'érable": the first choice goes on the shopping list.
  const first = slug.split(/(?:-et)?-ou-/)[0];
  const tail = first.replace(TAILS, '');
  const inner = CONTAINERS.exec(tail)?.[1];
  for (const text of [slug, first, tail, inner]) if (text) yield* trimmed(text);
}

/** Finds an ingredient by slug; falls back on the longest known name it contains to guess the aisle. */
export function lookup(slug) {
  let shortest = slug;
  for (const reading of readings(slug)) {
    const exact = CATALOG.get(reading);
    if (exact) return exact;
    if (reading.length < shortest.length) shortest = reading;
  }
  let best = null;
  for (const [key, value] of CATALOG) {
    if (`-${slug}-`.includes(`-${key}-`) && key.length > (best?.key.length ?? 0)) best = { key, value };
  }
  if (!best) return { id: shortest, name: null, aisle: 'other', staple: false, meat: false };
  // A longer name is a different ingredient ("tomate confite"), but sits in a similar aisle.
  return { id: shortest, name: null, aisle: best.value.aisle, staple: false, meat: best.value.meat };
}

/** True for a remark on its own, such as "haché" or "finement râpé". */
export const isDescription = (slug) => slug.split('-').every((word) => DESCRIPTORS.has(word));

export const catalogNames = () => [...new Set([...CATALOG.values()].map((value) => value.name))];
