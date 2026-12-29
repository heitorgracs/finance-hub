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

/** Before there is any data: how to begin. */
export const WELCOME_GUIDE: GuideStep[] = [
  { refs: ['GER-15.a'], title: 'Ligar os seus bancos', text: 'A Pluggy é o serviço que lê os bancos para o app. Na primeira vez você pega duas chaves com ela; o botão mostra como. Depois, ele abre a janela para conectar.' },
  { refs: ['GER-15.b'], title: 'Outros jeitos de começar', text: 'Sem banco, você responde sobre renda, contas e gastos, ou sai no meio e cadastra só as suas contas. A demonstração serve para passear com dados inventados.' },
  { refs: ['GER-15.c'], title: 'Onde ficam os seus dados', text: 'Passe o mouse em uma fonte para ver o que chega dela ao banco de dados. No quadro, o clique em cada item explica quem abre os arquivos. O app também pergunta ao GitHub se há versão nova, sem enviar nenhum dado seu.' },
];

/** What each screen explains, in the order a new person would read it. */
export const GUIDE: Record<RouteId, GuideStep[]> = {
  path: [
    { refs: ['CAM-01'], title: 'Quando você chega', text: 'A data muda sozinha com o que você guarda e gasta. Ela é uma conta, não uma promessa.' },
    { refs: ['CAM-03'], title: 'O caminho até lá', text: 'A linha cheia é o que já aconteceu. O pontilhado é o plano, e o riscado mostra as datas possíveis em meses mais leves ou mais pesados.' },
    { refs: ['CAM-04'], title: 'O que move a data', text: 'Mude quanto um gasto pode levar e veja quantos meses ele adianta. Só vale depois de levar para o próximo mês.' },
    { refs: ['CAM-05'], title: 'Um mês comum', text: 'Para onde vai o que entra: contas fixas, dia a dia, investimentos e cada destino.' },
    { refs: ['CAM-06'], title: 'Todos os destinos', text: 'O primeiro é o principal. Mude a ordem, os valores ou crie outro.' },
    { refs: ['CAM-07'], title: 'O primeiro destino', text: 'Uma compra, um valor guardado ou uma dívida que acaba antes.' },
    { refs: ['GER-04.d'], title: 'O que espera você', text: 'O anel fica vermelho quando há algo para resolver e verde quando está tudo em dia. O clique mostra a lista.' },
  ],
  closing: [
    { refs: ['FEC-01'], title: 'O combinado e o feito', text: 'O que você escolheu para o mês, ao lado do que o banco mostra.' },
    { refs: ['FEC-05'], title: 'Cada limite', text: 'A barra é o que saiu, e o traço é o combinado. O clique abre os lançamentos.' },
    { refs: ['FEC-08'], title: 'O próximo mês', text: 'Mantenha o mesmo combinado ou mude.' },
  ],
  days: [
    { refs: ['DIA-01'], title: 'Quanto cabe por dia', text: 'O que o dia a dia costuma levar, menos o que já saiu, dividido pelos dias que faltam.' },
    month,
    { refs: ['DIA-03'], title: 'Cada dia do mês', text: 'As barras cheias já aconteceram. As riscadas são os dias que faltam: clique em uma para planejar e veja as outras mudarem.' },
    { refs: ['DIA-04'], title: 'Contas fixas', text: 'Ficam fora das barras. O traço cheio já foi pago; o pontilhado ainda vem.' },
  ],
  habits: [
    { refs: ['HAB-03'], title: 'Onde o dinheiro vai por hábito', text: 'Cada linha mostra um ano de um assunto. O clique abre os dias e os lugares dele.' },
    { refs: ['HAB-04'], title: 'Os dias da semana', text: 'Em que dias as compras se concentram, nos últimos seis meses.' },
    { refs: ['HAB-05'], title: 'Lugares', text: 'Com que frequência você volta, há quantos meses seguidos e quanto custa uma compra comum.' },
    { refs: ['HAB-06'], title: 'Algumas vezes a menos', text: 'Diminua as vezes para ver o que muda no destino. Só vale depois de levar para o próximo mês.' },
    { refs: ['HAB-08'], title: 'Fora do costume', text: 'Compras bem acima do que você costuma gastar ali, e lugares novos.' },
  ],
  bills: [
    { refs: ['FIX-04'], title: 'O que já tem destino', text: 'Quanto da renda sai antes de qualquer escolha.' },
    { refs: ['FIX-09'], title: 'Contas que se repetem', text: 'O app sugere o que se repete todo mês. Você confirma e diz se divide a conta com alguém.' },
    { refs: ['FIX-05'], title: 'Cada conta', text: 'Quanto custa por mês e por ano, e se subiu. Desligar só mostra o efeito: nada é cancelado.' },
    { refs: ['FIX-03'], title: 'Cadastrar uma conta', text: 'Para o que o app ainda não encontrou sozinho.' },
  ],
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
    { refs: ['TRA-20'], title: 'Os dias do mês', text: 'Cada barra é o gasto de um dia. O clique mostra só aquele dia.' },
    { refs: ['TRA-07.g'], title: 'Olhar de outro jeito', text: 'Junte os lançamentos por dia, tag, lugar ou conta. Cada grupo mostra o total dele.' },
    { refs: ['TRA-08'], title: 'Classificar', text: 'Clique na tag de uma linha para mudar. O app lembra da escolha para os próximos iguais.' },
    { refs: ['TRA-08.c'], title: 'Ver tudo de um lançamento', text: 'Clique no nome para abrir a meta, a origem e quantas vezes você já comprou ali.' },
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
