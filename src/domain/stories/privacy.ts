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
    text: 'O app não tem nuvem, cadastro nem rastreamento. Ele só busca: saldos e lançamentos na Pluggy e na Binance, índices no Banco Central, preços no Yahoo Finance e versões novas no GitHub. O Yahoo recebe só os códigos das suas ações.',
  },
  {
    title: 'Só a sua conta deste computador abre os arquivos',
    text: 'Vale para o banco, os backups e o .env, onde você digita as suas chaves. Administradores do computador também conseguem abrir.',
  },
  {
    title: 'A sua senha criptografa tudo',
    text: 'Sem ela, ou sem o código de recuperação, o banco e os backups não abrem, nem para um administrador ou para quem copiar os arquivos. As chaves saem do .env e entram no banco criptografado.',
  },
] as const;

export const getCloudWarning = (service: string): string =>
  `A pasta do app está dentro do ${service}, que copia tudo para a internet, inclusive o seu banco de dados. Feche o app e mude a pasta de lugar.`;
