import type { RouteId } from '../types';

export interface GuideStep {
  /** Codes of the element it explains, as in docs/MAPA_DE_ELEMENTOS.md; the first on screen is shown. */
  refs: string[];
  title: string;
  text: string;
}

const month: GuideStep = {
  refs: ['GER-12'],
  title: 'O mês que você está vendo',
  text: 'As setas trocam o mês. O clique no nome abre o ano, com quanto você guardou e investiu em cada mês.',
};

/** What each screen explains, in the order a new person would read it. */
export const GUIDE: Record<RouteId, GuideStep[]> = {
  home: [
    { refs: ['INI-02'], title: 'O mês em uma frase', text: 'Passe o mouse em um valor para ver de onde ele vem. O clique abre os lançamentos que o formam.' },
    month,
    { refs: ['INI-03'], title: 'O caminho do dinheiro', text: 'À esquerda, o que entrou. À direita, para onde foi. Quanto mais grossa a faixa, maior o valor.' },
    { refs: ['INI-04'], title: 'Dia a dia', text: 'Cada barra é o gasto de um dia. Clique em uma para ver o mês até aquele dia, com o que entrou de novo aceso.' },
    { refs: ['INI-05'], title: 'Como você está hoje', text: 'Patrimônio, próxima fatura, gasto por dia e quantos meses os cofrinhos pagam. A comparação é com 30 dias atrás.' },
    { refs: ['GER-04.d'], title: 'O que espera você', text: 'O anel fica vermelho quando há algo para resolver e verde quando está tudo em dia. O clique mostra a lista.' },
    { refs: ['GER-04.a'], title: 'Buscar dados novos', text: 'Este botão lê os bancos de novo. O número ao lado mostra quantas novidades chegaram.' },
  ],
  budget: [
    { refs: ['ORC-02'], title: 'O que ainda cabe', text: 'Compara o que você gastou com o limite do mês. Passe o mouse em um valor para ver a conta.' },
    { refs: ['ORC-03'], title: 'Baldes de gasto', text: 'Cada balde é uma parte da sua renda. A marca na barra mostra em que ponto do mês você está.' },
    { refs: ['ORC-04'], title: 'Baldes de investimento', text: 'Aqui a barra cheia é boa: mostra quanto você já guardou ou investiu da meta.' },
    { refs: ['ORC-05'], title: 'Do seu jeito', text: 'Crie baldes, mude os nomes e ajuste as metas.' },
  ],
  transactions: [
    { refs: ['TRA-02'], title: 'O resumo da lista', text: 'Soma o que está na tela. Se você filtrar, ele muda junto.' },
    { refs: ['TRA-07'], title: 'Encontrar um lançamento', text: 'Busque por nome, valor ou código, como T12. Os filtros ligados aparecem aqui.' },
    { refs: ['TRA-08'], title: 'Classificar', text: 'Clique na meta ou na tag de uma linha para mudar. O app lembra da escolha para os próximos iguais.' },
    { refs: ['TRA-04'], title: 'Contas que se repetem', text: 'Em Recorrência, o app sugere o que se repete todo mês. Você confirma e diz se divide a conta com alguém.' },
  ],
  accounts: [
    { refs: ['CON-04'], title: 'Onde está o dinheiro', text: 'Cada parte da barra é uma conta ou um cofrinho.' },
    { refs: ['CON-05'], title: 'Suas contas', text: 'O saldo vem do banco. Em uma conta cadastrada à mão, é você quem o atualiza.' },
    { refs: ['CON-06'], title: 'Seus cartões', text: 'O dia em que cada cartão fecha e vence decide em qual fatura uma compra entra.' },
    { refs: ['CON-07'], title: 'Bancos conectados', text: 'Mostra quando cada banco foi lido e se algum pede para entrar de novo.' },
    { refs: ['CON-03'], title: 'Acrescentar uma conta', text: 'Conecte um banco pela Pluggy ou cadastre uma conta à mão.' },
  ],
  invoices: [
    { refs: ['FAT-04'], title: 'Faturas mês a mês', text: 'As próximas já aparecem com as parcelas que você comprou. Clique em uma coluna para abrir a fatura.' },
    { refs: ['FAT-05'], title: 'O que há na fatura', text: 'As compras do mês escolhido, separadas por cartão.' },
  ],
  debts: [
    { refs: ['DIV-04'], title: 'O que falta pagar', text: 'Cada contrato mostra a parcela e quando termina.' },
    { refs: ['DIV-03'], title: 'Cadastrar uma dívida', text: 'Os bancos não informam financiamentos, então você cadastra os seus à mão.' },
  ],
  investments: [
    { refs: ['INV-02'], title: 'O que mudou no mês', text: 'Separa o que você investiu e resgatou.' },
    { refs: ['INV-04'], title: 'Seus ativos', text: 'Quanto você pagou, quanto vale hoje e a diferença. O preço vem do mercado.' },
    { refs: ['INV-06'], title: 'Comparar com o mercado', text: 'Coloca a sua carteira ao lado do CDI e do Ibovespa.' },
    { refs: ['INV-07'], title: 'Dividendos', text: 'Uma barra por mês, com o que cada empresa pagou.' },
  ],
  yields: [
    { refs: ['REN-02'], title: 'De onde veio o rendimento', text: 'Separa cofrinhos, renda fixa e dividendos.' },
    { refs: ['REN-03', 'REN-08'], title: 'Cofrinhos', text: 'O rendimento é estimado pela taxa de cada um. No lápis, você muda o nome, a taxa e de quem ele é.' },
    { refs: ['REN-06'], title: 'Dividendos recebidos', text: 'Só o que já foi pago.' },
  ],
  tags: [
    { refs: ['TAG-05'], title: 'Para onde o dinheiro vai', text: 'Tags dizem com o que você gastou ou de onde recebeu. O clique em uma abre os lançamentos dela.' },
    { refs: ['TAG-03'], title: 'Criar uma tag', text: 'Escolha se ela serve para gastos, entradas ou os dois.' },
  ],
  settings: [
    { refs: ['CFG-03'], title: 'Três partes', text: 'Metas divide a sua renda. Regras classifica sozinho. Preferências e conexões guarda o resto.' },
    { refs: ['CFG-05'], title: 'Sua renda', text: 'É a base dos limites. Quando o mês passa dela, vale o que entrou de verdade.' },
    { refs: ['CFG-06'], title: 'Seus baldes', text: 'Arraste para mudar quanto da renda vai para cada um.' },
    { refs: ['CFG-10'], title: 'Suas regras', text: 'Uma regra dá meta e tag a todo lançamento com o mesmo nome. Vale a primeira que combinar.' },
    { refs: ['CFG-18'], title: 'De onde vêm os dados', text: 'Mostra o que está ligado e o que ainda falta configurar.' },
  ],
};
