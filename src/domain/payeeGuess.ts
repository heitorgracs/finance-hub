import { createCounterpartyReader, normText } from './ownTransfers';
import { hasNoPayee } from './merchantNormalizer';
import { keepByText } from './stateCache';
import type { FinanceState, Transaction } from './types';

/** Payments to a person have no category of the bank. */
export const PEOPLE = 'PEOPLE';

/** Well known names, and words that say what a place sells, by the category code Pluggy would give. First match wins. */
const NAMES: [string, RegExp][] = [
  ['1102', /\b(99 ?food|ifood|ifd|ze delivery|rappi|aiqfome|uber ?eats)\b/],
  ['1901', /\b(uber|99 ?(app|pop|taxis?|tecnologia)|cabify|indrive|taxi)\b/],
  ['0901', /\b(steam|steamgames|steampowered|playstation|psn|xbox|nintendo|epic games|riot games|roblox|blizzard)\b/],
  ['0902', /\b(netflix|disney|disneyplus|hbo|globoplay|prime ?video|amazon ?prime|crunchyroll|paramount)\b/],
  ['0903', /\b(spotify|deezer|tidal)\b/],
  ['09', /\b(google one|icloud|apple com bill|chatgpt|openai|canva|dropbox)\b/],
  ['0704', /\b(ingresso com|sympla|eventim|cinemark|cinepolis|kinoplex|cinemas?|teatro)\b/],
  ['12', /\b(airbnb|booking|decolar|hotel|pousada|hostel)\b/],
  ['0703', /\b(smart ?fit|gympass|wellhub|totalpass|academia)\b/],
  ['10', /\b(supermercados?|hipermercado|mercearia|hortifruti|sacolao|acougue|carrefour|assai|atacadao|pao de acucar|sams club)\b/],
  ['1101', /\b(restaurante|lanchonete|padaria|panificadora|pizzaria|churrascaria|hamburgueria|cafeteria|sorveteria|confeitaria|pastelaria|mc ?donald ?s?|burger king|starbucks|habibs)\b/],
  ['1802', /\b(farmacias?|drogarias?|drogasil|droga ?raia|pague menos|panvel)\b/],
  ['18', /\b(clinica|hospital|laboratorio|odontologia|dentista|psicologia)\b/],
  ['1905', /\b(posto|combustivel|combustiveis|estacionamento|estapar|sem parar|veloe|conectcar|pedagio)\b/],
  ['0702', /\b(faculdade|universidade|colegio|escola)\b/],
  ['0804', /\b(renner|riachuelo|shein|centauro|netshoes)\b/],
  ['08', /\b(shopee|aliexpress|amazon|mercado ?livre|magalu|magazine luiza|americanas|kabum)\b/],
];
const DELIVERY = '1102';

const plain = (text: string) => normText(text).replace(/[^a-z0-9]+/g, ' ').trim();
const codeOf = keepByText((text) => {
  const name = plain(text);
  return NAMES.find(([, re]) => re.test(name))?.[0] ?? '';
});

/** What a purchase is by the name of who was paid; empty when the name says nothing. */
export const guessCode = (tx: Transaction): string => codeOf([tx.description, tx.bankPayee ?? ''].join(' '));

/** The bank takes the delivery of an app of rides for a ride, so this one name is worth more than its category. */
export const isDelivery = (code: string): boolean => code === DELIVERY;

const FIRST_NAMES = new Set(
  `adriana adriano agatha alan alana alberto aldo alessandra alessandro alex alexandra alexandre alice aline alison allan alvaro amanda
  ana anderson andre andrea andreia andressa angela angelica angelo anna antonia antonio ariane arthur artur augusto barbara beatriz
  benedito benjamin bernardo bianca brenda breno bruna bruno caio camila carina carla carlos carolina caroline cassia catarina cecilia
  celia celso cesar cicero cintia clara claudia claudio cleber cleiton cleide cristian cristiane cristiano cristina daiane daniel
  daniela daniele danielle danilo davi david debora deise denis denise diana diego diogo douglas edson eduarda eduardo elaine elena
  eliana eliane elias elisa elisangela elizabeth ellen eloisa emanuel emanuelle emerson enzo eric erica erick erika ester eva evandro
  evelyn everton fabiana fabiano fabio fabiola fabricio fatima felipe fernanda fernando flavia flavio francisca francisco gabriel
  gabriela gabrielle geovana geraldo gilberto gilmar giovana giovanna giovanni gisele giulia glaucia gloria graziela guilherme gustavo
  heitor helena helio heloisa henrique hugo iago ian igor ingrid irene isabel isabela isabella isabelle isadora israel ivan ivone
  jackson jacqueline jaime janaina jaqueline jean jefferson jessica joana joao joaquim joel jonas jonathan jorge jose joyce julia
  juliana juliano julio junior karen karina karine katia kelly larissa laura leandro leonardo leticia lidia lilian livia lorena
  lourdes luan luana lucas lucia luciana luciane luciano lucilene luis luisa luiz luiza luzia magda maicon manuela marcela marcelo
  marcia marcio marco marcos maria mariana marilia marina mario marisa marlene marta mateus matheus mauricio mauro mayara melissa
  michel michele michelle miguel milena miriam moises monica murilo nadia natalia nathalia nelson nicolas nicole nilton nubia odair
  olivia orlando osvaldo otavio pamela patricia paula paulo pedro priscila rafael rafaela raimunda raimundo raphael raquel raul rebeca
  regiane regina reginaldo renan renata renato ricardo rita roberta roberto robson rodolfo rodrigo rogerio romulo ronaldo rosa rosana
  rosangela rosemeire rosilene rubens ruth sabrina samara samuel sandra sandro sara sarah sebastiao sergio sheila sidnei silvana silvia
  silvio simone sofia sonia sophia stefany stephanie suelen suely suzana tainara tais talita tamara tania tatiana tatiane teresa
  terezinha thais thales thalita thiago tiago tomas valdir valentina valeria vanderlei vanessa vera veronica vicente victor victoria
  vinicius vitor vitoria viviane wagner walter wanderson wellington wesley william willian wilson yago yara yasmin yuri zelia`.split(/\s+/)
);
/** With one of these, the name of a person is the name of a shop. */
const BUSINESS_RE =
  /\b(ltda|eireli|mei|me|epp|sa|cia|comercio|comercial|servicos?|loja|lojas|store|shop|modas?|bar|cafe|doces|salao|studio|estudio|beleza|barbearia|oficina|auto|pecas|imoveis|construcoes|materiais|transportes|produtos|bebidas|alimentos|consultoria|associacao|igreja|instituto|condominio|cobrancas?|pagamentos|tecnologia|eventos|pet|lanches|burger|pizza|variedades|bazar|papelaria|otica|boutique|confeccoes)\b/;
const SENT_RE = /\b(pix|ted|doc|transf\w*)\b/;

/** Whether money was sent to someone other than the user: a first name known in Brazil, and at least one surname. */
export function createPersonFinder(state: Pick<FinanceState, 'accounts' | 'preferences'>): (tx: Transaction) => boolean {
  const read = createCounterpartyReader(state);
  return (tx) => {
    const text = normText(tx.pluggyOriginal?.description ?? tx.description);
    if (!SENT_RE.test(text)) return false;
    const { kind, key } = read(hasNoPayee(text) ? (tx.bankPayee ?? '') : text);
    const words = key.split(' ');
    return kind === 'OTHER' && words.length >= 2 && FIRST_NAMES.has(words[0]) && !BUSINESS_RE.test(plain(text)) && !BUSINESS_RE.test(plain(tx.bankPayee ?? ''));
  };
}
