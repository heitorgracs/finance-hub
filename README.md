# Finance Hub

App de finanças pessoais que roda no seu computador. Ele junta contas, cartões, cofrinhos e investimentos e mostra de onde o dinheiro veio e para onde foi.

Seus dados ficam em um banco local, na pasta `data/`. O app não tem servidor próprio nem cadastro.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="manual/imagens/inicio-claro.png">
  <img src="manual/imagens/inicio.png" alt="Início do Finance Hub: a frase do mês e um diagrama com o caminho do dinheiro">
</picture>

*As imagens são da demonstração do app, com dados inventados.*

[O que ele faz](#o-que-ele-faz) · [Começar](#começar) · [Conectar seus bancos](#conectar-seus-bancos) · [Manual de utilização](manual/README.md)

## O que ele faz

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="manual/imagens/orcamento.png" alt="Orçamento, com uma barra para cada balde"><br>
      <b>Orçamento.</b> Quanto ainda cabe no mês, em cada parte da sua renda.
    </td>
    <td width="50%" valign="top">
      <img src="manual/imagens/transacoes.png" alt="Lista de transações por dia"><br>
      <b>Transações.</b> Todos os bancos em uma lista só, com busca, filtros e regras que classificam sozinhas.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="manual/imagens/faturas.png" alt="Faturas mês a mês"><br>
      <b>Faturas.</b> O que vence agora e as parcelas que já estão nos próximos meses.
    </td>
    <td valign="top">
      <img src="manual/imagens/investimentos.png" alt="Investimentos, com o valor de cada ativo"><br>
      <b>Investimentos.</b> Quanto cada ativo vale, quanto você pagou e os dividendos recebidos.
    </td>
  </tr>
</table>

O app também acompanha contas que se repetem, cofrinhos, rendimentos e dívidas. O [manual](manual/README.md) mostra cada tela.

## Começar

Você precisa do [Node.js](https://nodejs.org) 24 ou mais novo.

1. Baixe o projeto: no GitHub, **Code › Download ZIP**, e extraia a pasta.
2. Abra um terminal na pasta e instale:

   ```
   npm install
   ```

3. Abra o app:

   ```
   npm start
   ```

4. No navegador, entre em `http://financehub.localhost:3001`. Se o seu navegador não abrir esse endereço, use `http://localhost:3001`.

O app abre vazio e ainda sem banco de dados: ele só é criado quando você conecta um banco ou a Binance, importa a planilha da B3 ou salva algo à mão. Para conhecê-lo antes de conectar um banco, clique em **Ver a demonstração**: são dados inventados, separados dos seus. Em qualquer tela, o botão **?** explica cada parte.

Para fechar, aperte `Ctrl + C` no terminal. Da próxima vez, basta `npm start`.

## Conectar seus bancos

### 1. Crie o arquivo `.env`

Faça uma cópia de `.env.example` com o nome `.env`, na mesma pasta. No Windows:

```
copy .env.example .env
```

No Mac ou Linux:

```
cp .env.example .env
```

| Nome | Para quê | Obrigatório |
|---|---|---|
| `PLUGGY_CLIENT_ID` | Ler seus bancos pelo Open Finance | Para conectar bancos |
| `PLUGGY_CLIENT_SECRET` | Senha que acompanha o código acima | Para conectar bancos |
| `BINANCE_API_KEY` | Ler seu saldo na Binance | Não |
| `BINANCE_API_SECRET` | Senha que acompanha a chave acima | Não |

Preencha depois do `=`, sem espaços nem aspas. Não mande esse arquivo para ninguém.

### 2. Pegue as chaves da Pluggy

A [Pluggy](https://pluggy.ai) é a empresa que lê os bancos, com a sua autorização. Para uso pessoal, com os seus próprios dados, ela não cobra.

1. Entre em [meu.pluggy.ai](https://meu.pluggy.ai) e conecte seus bancos.
2. Crie uma conta e uma aplicação em [dashboard.pluggy.ai](https://dashboard.pluggy.ai).
3. Copie o **Client ID** e o **Client Secret** da aplicação para o `.env`. O segredo aparece uma vez só.
4. Feche o app e abra de novo com `npm start`.
5. Clique em **Criar senha** e guarde o código de recuperação que o app mostra.
6. Clique em **Conectar um banco**, escolha **MeuPluggy** e entre com a conta do passo 1. Repita para cada banco.

Bom saber:

- O MeuPluggy busca dados novos uma vez por dia. Sincronizar no app traz a última leitura dele.
- A autorização vale um ano. Depois disso, o app pede para entrar de novo.
- A Pluggy também oferece um caminho novo, em **Acesso à API**, que entrega as chaves e um `itemId` por banco. Nele, use **Nova conta › Vincular conexão existente** e cole o `itemId`. Esse caminho ainda não foi testado com o Finance Hub.

O passo a passo oficial está no [guia de uso pessoal da Pluggy](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use).

### 3. Binance (opcional)

Na Binance, em **Gerenciamento de API**, crie uma chave gerada pelo sistema, só com permissão de leitura. O app recusa uma chave que possa negociar ou sacar.

### 4. Ações e fundos da B3 (opcional)

Baixe as planilhas `.xlsx` de posição, movimentação e negociação na [Área do Investidor](https://www.investidor.b3.com.br) e envie em **Patrimônio › Investimentos › Importar B3**.

## Deixar do seu jeito

- **Metas:** em Configurações, informe a sua renda e quanto dela vai para cada balde.
- **Regras:** dão meta e tag sozinhas a lançamentos com o mesmo nome.
- **Recorrência:** em Transações, confirme as contas que se repetem e diga se divide alguma com alguém.
- **Cofrinhos:** em Rendimentos, ajuste a taxa e diga se algum é de outra pessoa. O dinheiro dela não entra nas suas somas.

O [manual de utilização](manual/README.md) explica cada tela, com imagens, uma rotina sugerida e os atalhos.

## Seus dados

- **Quando o banco é criado:** no seu primeiro dado. Pode ser a conexão com um banco ou com a Binance, a planilha da B3 ou uma conta salva à mão. Antes disso, não existe nenhum arquivo.
- **Onde ficam:** em `data/finance-hub.cofre`, só no seu computador. O app só responde a este computador.
- **Senha:** o app pede uma senha para abrir. Ela criptografa o banco, os backups e as chaves (AES-256). O app bloqueia sozinho depois de 15 minutos sem uso; o tempo muda em Configurações.
- **Se você esquecer a senha:** use o código de recuperação, que aparece uma vez, quando você cria a senha. Guarde-o fora do computador. **Sem a senha e sem o código, ninguém consegue abrir os seus dados.**
- **Nenhum dado seu é enviado:** o app não tem nuvem, cadastro nem rastreamento, e o navegador bloqueia qualquer envio das telas para fora. As planilhas da B3 são lidas no próprio computador.
- **Quem abre os arquivos:** só a sua conta do computador e os administradores dele. O app restringe a pasta `data/` e o `.env` toda vez que abre.
- **Suas chaves:** você as digita no `.env`. Com a senha criada, o app as guarda no banco criptografado e apaga os valores do `.env`. Para trocar uma chave, digite a nova ali e abra o app. Elas nunca aparecem na tela.
- **Backup:** `npm run backup` guarda uma cópia em `data/backups/`. Para voltar a ela, feche o app e use `npm run backup:restore -- <arquivo>`, que pede a senha.
- **O que o app busca fora:** saldos e lançamentos na Pluggy e na Binance, com as suas chaves; CDI no Banco Central; Ibovespa e cotações no Yahoo Finance, que recebe só os códigos das suas ações; e versões novas no GitHub, o que pode ser desligado.

Para se proteger ainda mais:

- **Não ponha a pasta do app no OneDrive, Dropbox, Google Drive ou iCloud.** Eles copiariam o seu banco de dados para a internet. O app avisa se isso acontecer.
- **Use senha na sua conta do computador e bloqueie a tela quando sair.** Com o app aberto, quem usar a sua conta vê o que está na tela. Um programa malicioso instalado na sua conta também poderia ler o que você digita.
- **Se você já usava o app sem senha, ligue a criptografia do disco.** Os arquivos antigos são apagados, mas programas de recuperação às vezes encontram restos no disco.
- **Se você escolher usar sem senha**, o navegador guarda uma cópia da última tela, para quando o app está desligado. Com senha, ela não existe.

## Atualizar o app

O app se atualiza sozinho. Quando há uma versão nova, ele avisa e mostra o que muda. Clique em **Atualizar agora**: ele guarda uma cópia dos seus dados, baixa a versão nova e abre de novo. Se algo falhar, volta para a versão anterior.

Para verificar na hora, vá em **Configurações › Preferências e conexões › Versão do app**.

### Versão 1.0.0

A primeira versão ainda não se atualiza. Quem está nela faz isto uma vez só. Antes, rode `npm run backup` e feche o app com `Ctrl + C`.

**Se você baixou com o Git**, na pasta do app:

```
git pull
npm install
npm start
```

**Se você baixou o ZIP**, baixe o novo, extraia em outra pasta, copie para ela a pasta `data/` e o arquivo `.env` da antiga e rode `npm install` e `npm start`. Só apague a pasta antiga depois de conferir seus dados.

## Se algo der errado

| O que aparece | O que fazer |
|---|---|
| `EADDRINUSE` ao abrir | O app já está aberto em outro terminal. Feche o outro. |
| "Falta configurar" em Configurações | Confira se o arquivo se chama `.env`, e não `.env.txt`, e abra o app de novo. |
| O banco não tem dados de hoje | O MeuPluggy ainda não leu o banco hoje. Tente mais tarde. |
| Um banco que pede novo acesso, nas pendências | A autorização venceu. Clique nas suas iniciais, abra as pendências e entre de novo no banco. |
