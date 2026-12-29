<picture>
  <source media="(prefers-color-scheme: light)" srcset="manual/imagens/banner-claro.svg">
  <img src="manual/imagens/banner-escuro.svg" alt="Finance Hub. Seu dinheiro tem um caminho. Veja aonde ele chega.">
</picture>

<p align="center">
  <a href="https://github.com/heitorgracs/finance-hub/archive/refs/heads/main.zip"><picture><source media="(prefers-color-scheme: light)" srcset="manual/imagens/botao-baixar-claro.svg"><img src="manual/imagens/botao-baixar-escuro.svg" alt="Baixar"></picture></a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/package-json/v/heitorgracs/finance-hub?label=vers%C3%A3o&labelColor=141414&color=1fa37c" alt="Versão">
  <img src="https://img.shields.io/badge/dados-no%20seu%20computador-1fa37c?labelColor=141414" alt="Dados no seu computador">
  <img src="https://img.shields.io/badge/Windows%20%C2%B7%20Mac%20%C2%B7%20Linux-141414" alt="Windows, Mac e Linux">
</p>

O extrato conta o que já passou. O Finance Hub junta bancos, cartões e investimentos e mostra o que vem depois: **quando você chega aonde quer, e o que muda essa data.**

## Veja para onde o dinheiro foi

O mês inteiro em um desenho. Passe o mouse em uma faixa para ver o que há nela.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="manual/imagens/cena-mes-claro.png">
  <img src="manual/imagens/cena-mes-escuro.png" alt="O mês em um diagrama: de onde o dinheiro veio e para onde foi">
</picture>

## Teste antes de comprar

Uma compra de R$ 6.000 em 10 vezes: as próximas faturas sobem, e a sua reserva atrasa um mês.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="manual/imagens/cena-comprar-claro.png">
  <img src="manual/imagens/cena-comprar-escuro.png" alt="Faturas mês a mês, com uma compra parcelada que ainda não existe">
</picture>

## Mude a data

Com metade dos gastos em supermercado, lazer e tecnologia, a reserva de novembro fica pronta em setembro.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="manual/imagens/cena-mudar-claro.png">
  <img src="manual/imagens/cena-mudar-escuro.png" alt="O caminho até uma reserva de R$ 60.000 e os gastos que mudam a data">
</picture>

<sub>Pessoas e valores são inventados.</sub>

## Seus dados ficam com você

- **Sem cadastro e sem nuvem.** O banco de dados é um arquivo no seu computador.
- **Só leitura.** O app não faz Pix, não paga e não investe.
- **Senha, se quiser.** Com ela, tudo que o app salva é criptografado.

<details>
<summary><b>Tudo sobre privacidade, senha e backup</b></summary>

- **Quando o banco é criado:** no seu primeiro dado. Pode ser a conexão com um banco ou com a Binance, a planilha da B3 ou uma conta salva à mão. Antes disso, não existe nenhum arquivo.
- **Onde ficam:** em `data/finance-hub.db`, só no seu computador. Com senha, em `data/finance-hub.cofre`. O app só responde a este computador.
- **Senha, se você quiser:** ela é opcional e fica em **Configurações › Preferências e conexões**. Com ela, o app pede a senha para abrir e criptografa o banco, os backups e as chaves (AES-256). O app bloqueia sozinho depois de 15 minutos sem uso; o tempo muda em Configurações.
- **Se você esquecer a senha:** use o código de recuperação, que aparece uma vez, quando você cria a senha. Guarde-o fora do computador. **Sem a senha e sem o código, ninguém consegue abrir os seus dados.**
- **Nenhum dado seu é enviado:** o app não tem nuvem, cadastro nem rastreamento, e o navegador bloqueia qualquer envio das telas para fora. As planilhas da B3 são lidas no próprio computador.
- **Quem abre os arquivos:** só a sua conta do computador e os administradores dele. O app restringe a pasta `data/` e o `.env` toda vez que abre.
- **Suas chaves:** você as digita no `.env`. Com a senha criada, o app as guarda no banco criptografado e apaga os valores do `.env`. Para trocar uma chave, digite a nova ali e abra o app. Elas nunca aparecem na tela.
- **Backup:** `npm run backup` guarda uma cópia em `data/backups/`. Para voltar a ela, feche o app e use `npm run backup:restore -- <arquivo>`, que pede a senha, se houver.
- **O que o app busca fora:** saldos e lançamentos na Pluggy e na Binance, com as suas chaves; CDI e câmbio no Banco Central; Ibovespa e cotações no Yahoo Finance, que recebe só os códigos das suas ações; e versões novas no GitHub, o que pode ser desligado.

Para se proteger ainda mais:

- **Não ponha a pasta do app no OneDrive, Dropbox, Google Drive ou iCloud.** Eles copiariam o seu banco de dados para a internet. O app avisa se isso acontecer.
- **Use senha na sua conta do computador e bloqueie a tela quando sair.** Com o app aberto, quem usar a sua conta vê o que está na tela. Um programa malicioso instalado na sua conta também poderia ler o que você digita.
- **Se você já usava o app sem senha, ligue a criptografia do disco.** Os arquivos antigos são apagados, mas programas de recuperação às vezes encontram restos no disco.
- **Se mais gente usa este computador, crie a senha.** Sem ela, os arquivos não são criptografados, as chaves continuam no `.env`, e outra conta do computador consegue abrir o endereço do app enquanto ele estiver ligado. Além disso, o navegador guarda uma cópia da última tela, para quando o app está desligado. Com senha, ela não existe.

</details>

## Comece agora

1. Instale o [Node.js](https://nodejs.org) 24 ou mais novo.
2. [Baixe o Finance Hub](https://github.com/heitorgracs/finance-hub/archive/refs/heads/main.zip) e extraia a pasta.
3. Abra um terminal nessa pasta e rode:

   ```
   npm install
   npm start
   ```

4. Entre em `http://financehub.localhost:3001`.

O app abre vazio. Conecte um banco, comece sem banco ou veja a demonstração. Da próxima vez, basta `npm start`.

## Conectar seus bancos

A leitura passa pela [Pluggy](https://pluggy.ai), com a sua autorização. Para uso pessoal, ela não cobra. Também dá para trazer a B3, por planilha, e a Binance.

<details>
<summary><b>Passo a passo das chaves</b></summary>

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
5. Clique em **Conectar meus bancos**. Escolha **MeuPluggy** e entre com a conta do passo 1. Repita para cada banco.

Bom saber:

- O MeuPluggy busca dados novos uma vez por dia. Sincronizar no app traz a última leitura dele.
- A autorização vale um ano. Depois disso, o app pede para entrar de novo.
- A Pluggy também oferece um caminho novo, em **Acesso à API**, que entrega as chaves e um `itemId` por banco. Nele, use **Nova conta › Vincular conexão existente** e cole todos os `itemId` de uma vez, um por linha. Esse caminho ainda não foi testado com o Finance Hub.

O passo a passo oficial está no [guia de uso pessoal da Pluggy](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use).

### 3. Binance (opcional)

Na Binance, em **Gerenciamento de API**, crie uma chave gerada pelo sistema, só com permissão de leitura. O app recusa uma chave que possa negociar ou sacar.

### 4. Ações e fundos da B3 (opcional)

Baixe as planilhas `.xlsx` de posição, movimentação e negociação na [Área do Investidor](https://www.investidor.b3.com.br) e envie em **Patrimônio › Investimentos › Importar B3**.

</details>

## Precisa de ajuda?

O **[manual](manual/README.md)** mostra cada tela. Dentro do app, o botão **?** explica a que está aberta.

<details>
<summary><b>Deixar do seu jeito</b></summary>

- **Metas:** em Configurações, informe a sua renda e quanto dela vai para cada balde.
- **Regras:** dão meta e tag sozinhas a lançamentos com o mesmo nome.
- **Contas fixas:** em Hábitos, confirme as contas que se repetem e diga se divide alguma com alguém.
- **Cofrinhos:** em Rendimentos, ajuste a taxa e diga se algum é de outra pessoa. O dinheiro dela não entra nas suas somas.

O [manual de utilização](manual/README.md) explica cada tela, com imagens, uma rotina sugerida e os atalhos.

</details>

<details>
<summary><b>Atualizar o app</b></summary>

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

</details>

<details>
<summary><b>Se algo der errado</b></summary>

Se o navegador não abrir `financehub.localhost`, use `http://localhost:3001`. Para fechar o app, aperte `Ctrl + C` no terminal.

| O que aparece | O que fazer |
|---|---|
| `EADDRINUSE` ao abrir | O app já está aberto em outro terminal. Feche o outro. |
| "Falta configurar" em Configurações | Confira se o arquivo se chama `.env`, e não `.env.txt`, e abra o app de novo. |
| O banco não tem dados de hoje | O MeuPluggy ainda não leu o banco hoje. Tente mais tarde. |
| Um banco que pede novo acesso, nas pendências | A autorização venceu. Clique nas suas iniciais, abra as pendências e entre de novo no banco. |

</details>

<a name="contar-um-problema"></a>

<details>
<summary><b>Contar um problema</b></summary>

Cada parte da tela tem um código, como `INI-03`. Com ele, dá para saber exatamente do que você está falando.

1. Na tela com o problema, aperte `Alt + M` ou clique nas suas iniciais e em **Mostrar códigos da tela**.
2. Passe o mouse em um código para ver a parte que ele marca, e clique para copiá-lo. `Alt + M` de novo esconde os códigos.
3. Mande o código, o que você fez, o que esperava e o que aconteceu. Diga também a versão, que está em **Configurações › Preferências e conexões › Versão do app**.

Antes de tirar uma foto da tela, clique no **olho**, no topo, para esconder os valores. Nomes de lojas, pessoas e bancos continuam aparecendo: confira a imagem antes de mandar. Nunca mande o arquivo `.env` nem a pasta `data/`.

</details>
