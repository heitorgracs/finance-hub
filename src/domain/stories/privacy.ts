/** What the app promises about the user's data. Each line is kept by the code: see docs/PRIVACIDADE.md. */
export const DATABASE_FILE = 'data/finance-hub.db';
/** With a password, in its place. */
export const ENCRYPTED_FILE = 'data/finance-hub.cofre';

export const DATA_PROMISES = [
  {
    title: 'O banco de dados é criado neste computador',
    text: 'Ele nasce quando você conecta um banco ou a Binance, importa a planilha da B3 ou salva algo à mão. Antes disso, não existe nenhum arquivo.',
  },
  {
    title: 'Nenhum dado seu é enviado',
    text: 'O app não tem nuvem, cadastro nem rastreamento. Ele só busca: saldos e lançamentos na Pluggy e na Binance, índices e câmbio no Banco Central, preços no Yahoo Finance e versões novas no GitHub. O Yahoo recebe só os códigos das suas ações.',
  },
  {
    title: 'Só a sua conta deste computador abre os arquivos',
    text: 'Vale para o banco, os backups e o .env, onde você digita as suas chaves. Administradores do computador também conseguem abrir.',
  },
] as const;

/** Where the user's data comes from, and what of it is kept. The app also asks GitHub for new versions: that brings no data and is said in the guide. */
export const SOURCES = [
  {
    name: 'Pluggy',
    what: 'saldos e lançamentos dos bancos',
    brings: [
      { name: 'Contas', kept: 'Saldo de cada conta' },
      { name: 'Cartões', kept: 'Compras e parcelas' },
      { name: 'Faturas', kept: 'Valor e vencimento' },
      { name: 'Investimentos', kept: 'Posição atual' },
    ],
  },
  {
    name: 'B3',
    what: 'planilhas que você importa',
    brings: [
      { name: 'Posição', kept: 'Quantidade de cada ativo' },
      { name: 'Negociações', kept: 'Preço médio de compra' },
      { name: 'Proventos', kept: 'Valor e data' },
    ],
  },
  {
    name: 'Binance',
    what: 'saldos e lançamentos',
    brings: [
      { name: 'Saldos', kept: 'Quantidade de cada moeda' },
      { name: 'Compras', kept: 'Valor e data' },
      { name: 'Pix', kept: 'Valor e data' },
    ],
  },
  {
    name: 'Banco Central',
    what: 'índices e câmbio',
    brings: [
      { name: 'CDI', kept: 'Taxa oficial' },
      { name: 'Câmbio', kept: 'Cotação oficial' },
    ],
  },
  {
    name: 'Yahoo Finance',
    what: 'preços; recebe só os códigos das ações',
    brings: [
      { name: 'Preços das ações', kept: 'Cotação mais recente' },
      { name: 'Ibovespa', kept: 'Comparação da carteira' },
    ],
  },
] as const;

/** The same promises, short enough for the first screen; the whole of each opens on a click. */
export const KEPT_HERE = [
  {
    title: 'Banco de dados local',
    text: 'Criado quando você salva o primeiro dado.',
    more: 'Conectar um banco, importar a planilha da B3 ou registrar algo à mão cria o arquivo. Antes disso, ele não existe.',
  },
  {
    title: 'Acesso restrito',
    text: 'Somente pela sua conta neste computador.',
    more: 'Vale para os arquivos do app. Sem uma senha do app, um administrador do computador também consegue abrir.',
  },
  {
    title: 'Criptografia',
    text: 'Opcional, com uma senha do app.',
    more: 'A senha se cria em Configurações e vem com um código de recuperação. Sem os dois, ninguém abre os dados.',
  },
] as const;

export const getCloudWarning = (service: string): string =>
  `A pasta do app está dentro do ${service}, que copia tudo para a internet, inclusive o seu banco de dados. Feche o app e mude a pasta de lugar.`;
