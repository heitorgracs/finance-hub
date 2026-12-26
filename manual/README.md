# Manual do Finance Hub

Como usar cada tela. Para instalar o app e conectar seus bancos, veja o [README](../README.md).

As imagens são da demonstração do app: pessoas, valores e lançamentos são inventados.

**Neste manual**

- [Primeiro acesso](#primeiro-acesso)
- [O que há em toda tela](#o-que-há-em-toda-tela)
- [Início](#início)
- [Orçamento](#orçamento)
- [Transações](#transações)
- [Contas](#contas): saldos, faturas e dívidas
- [Patrimônio](#patrimônio): investimentos e rendimentos
- [Tags](#tags)
- [Configurações](#configurações)
- [Rotina sugerida](#rotina-sugerida)
- [Atualizar o app](#atualizar-o-app)
- [Atalhos](#atalhos)
- [Palavras que o app usa](#palavras-que-o-app-usa)

## Primeiro acesso

![Boas-vindas, com os três passos para conectar um banco](imagens/boas-vindas.png)

O app abre vazio e oferece três começos:

- **Conectar seus bancos:** siga os três passos da tela. As chaves estão explicadas no [README](../README.md#conectar-seus-bancos).
- **Ver a demonstração:** abre o app com dados inventados. Nada do que você mudar ali é gravado nos seus dados.
- **Cadastrar contas à mão:** para usar sem conectar um banco. Você cria as contas e os lançamentos.

**Criar senha** vem antes do primeiro banco. A senha criptografa tudo que o app salva e é pedida sempre que ele abre. O app mostra então um **código de recuperação**, uma única vez: guarde-o fora do computador, porque só ele abre os seus dados se você esquecer a senha. Para trocar a senha, bloquear o app ou mudar o tempo de bloqueio, vá em **Configurações › Preferências e conexões › Senha do app**.

O banco de dados ainda não existe nesse momento. Ele é criado no seu computador quando você conecta um banco ou a Binance, importa a planilha da B3 ou salva algo à mão. **Nenhum dado seu é enviado:** a parte "Seus dados ficam com você" mostra o que o app busca fora e quem pode abrir os arquivos.

### Pré-configuração

Depois da primeira conexão, o app sugere uma organização e você confere:

1. **Contas:** o nome e a taxa de cada cofrinho, e se ele é seu ou de outra pessoa.
2. **Renda:** quais entradas são salário.
3. **Gastos:** a tag de cada tipo de gasto. Os que o banco não explica aparecem juntos por nome, e uma resposta vale para todos.
4. **Contas fixas:** o que parece se repetir todo mês.
5. **Limites:** quanto gastar em cada balde, a partir do que você já gasta ou de uma divisão pronta da renda.
6. **Conferir:** o resumo. Só aqui as escolhas são gravadas.

**Fazer depois** fecha as sugestões. Para voltar a elas, clique nas suas iniciais e em **Pré-configuração**.

## O que há em toda tela

O menu do topo tem as cinco seções, o mês e estes botões, da esquerda para a direita:

| Botão | O que faz |
|---|---|
| Setas em círculo | Busca dados novos nos bancos. |
| Seta ou número | Abre as novidades: o que chegou ou mudou desde a última vez. |
| Olho | Esconde os valores, para usar o app perto de outras pessoas. |
| Sol ou lua | Troca o tema claro pelo escuro. |
| **?** | Abre o guia da tela. |
| Suas iniciais | Pendências, Configurações, Tags, Pré-configuração e atalhos. |

Passe o mouse em um valor sublinhado para ver de onde ele vem. Na maioria deles, o clique abre os lançamentos que o formam.

### Pendências

![Lista de pendências, aberta pelo menu das iniciais](imagens/pendencias.png)

O anel em volta das suas iniciais fica vermelho quando algo espera você e verde quando está tudo em dia. Clique nas iniciais e na linha das pendências para ver a lista. Cada item leva aonde se resolve.

Ali aparecem bancos que pedem novo acesso, contas que não fecham, lançamentos a confirmar, cofrinhos a conferir, contas que parecem se repetir, tags sugeridas e a pré-configuração por terminar.

### O guia da tela

![O guia destaca o diagrama do Início e explica o que ele mostra](imagens/guia.png)

O botão **?** aponta um elemento por vez e explica o que ele mostra. Avance com **Próximo** ou com as setas do teclado, e feche com `Esc`.

### Trocar o mês

![Painel do ano, com quanto foi guardado e investido em cada mês](imagens/meses.png)

As setas ao lado do mês voltam e avançam. O clique no nome do mês abre o ano, com quanto você guardou e investiu em cada um. No Início, **3 meses** e **Ano** somam vários meses.

## Início

![Início, com a frase do mês e o diagrama do dinheiro](imagens/inicio.png)

Responde quanto do que entrou não foi gasto, e para onde foi o resto.

- **A frase do mês** diz quanto entrou, quanto você gastou, guardou e investiu, o que está no cartão e o que sobrou.
- **O diagrama** mostra o caminho do dinheiro: à esquerda, o que entrou; à direita, para onde foi. Quanto mais grossa a faixa, maior o valor.
- **A faixa listrada** é o que você comprou no cartão e ainda não pagou.
- **As barras dos dias**, abaixo do diagrama, mostram o gasto de cada dia. Clique em uma para ver o mês até aquele dia.
- **Os quatro números do fim** são patrimônio, próxima fatura, gasto por dia e quantos meses os seus cofrinhos pagam só o essencial.

Aponte para um valor e o diagrama destaca só a parte dele:

![O valor gasto apontado, com só os gastos acesos no diagrama](imagens/inicio-detalhe.png)

Acima do diagrama, **Comparar com o mês anterior** mostra quanto cada item já é do total do mês passado, e **Ver à vista e cartão** separa os gastos pela forma de pagamento.

## Orçamento

![Orçamento, com uma barra para cada balde](imagens/orcamento.png)

Responde quanto ainda cabe no mês. Cada balde é uma parte da sua renda:

- **Para gastar:** o traço branco é o limite, e a seta mostra em que ponto do mês você está. Barra depois da seta quer dizer gasto mais rápido que o mês.
- **Para investir:** aqui a barra cheia é boa. Ela mostra quanto da meta você já guardou ou investiu.
- **Sem meta:** gastos que ainda não têm balde. Escolha um para cada, no fim da tela.

Os três pontos ao lado de um balde abrem as opções dele. No fim da tela, crie um balde ou ajuste as metas.

## Transações

![Transações, com busca, filtros e a lista por dia](imagens/transacoes.png)

Todos os lançamentos do mês, por dia.

- **Encontrar:** busque por nome ou código e filtre por tipo, conta, meta ou tag. O resumo do topo soma só o que está na lista.
- **Classificar:** clique na meta ou na tag de uma linha. Se houver lançamentos parecidos, o app oferece classificar todos.
- **Mudar vários de uma vez:** marque as linhas e escolha a meta na barra que aparece.
- **Outras ações:** os três pontos da linha permitem editar, dividir, marcar como transferência, ocultar ou excluir.
- **A confirmar:** em alguns lançamentos o app precisa da sua resposta, como dizer se um valor é 13º ou se alguém pagou parte de um gasto.
- **Lançamento manual:** para o que o banco não informa, como um gasto em dinheiro.

### Contas que se repetem

![Aba Recorrência, com sugestões para confirmar](imagens/recorrencia.png)

Na aba **Recorrência**, o app sugere o que parece se repetir. Clique em **Confirmar** ou em **Não se repete**.

Ao confirmar, diga se você divide a conta com alguém e se ela é essencial. O app passa a contar só a sua parte e avisa quando um pagamento não chegou ou veio acima do esperado.

## Contas

### Saldos

![Saldos das contas e dos cofrinhos](imagens/contas.png)

Quanto você tem hoje e onde está. A barra separa contas e cofrinhos. Abaixo ficam os cartões, com o limite usado, e os bancos conectados, com a hora da última leitura.

**Nova conta** conecta um banco ou cadastra uma conta à mão. Em uma conta cadastrada à mão, é você quem atualiza o saldo.

### Faturas

![Faturas mês a mês, com as parcelas futuras listradas](imagens/faturas.png)

Uma coluna por mês de vencimento. As listradas são parcelas que você já comprou. Clique em uma coluna para ver as faturas do mês e, em cada cartão, as compras.

Se uma compra aparecer na fatura errada, confira os dias de fechamento e vencimento do cartão em **Saldos**.

### Dívidas

![Dívida com as parcelas pagas e as que faltam](imagens/dividas.png)

Os bancos não informam financiamentos, então você cadastra os seus em **Nova dívida**. A cada mês, use **Registrar parcela paga**.

A aba só aparece quando há uma dívida. Para cadastrar a primeira, use o link no fim de **Saldos**.

## Patrimônio

### Investimentos

![Investimentos, com quanto cada ativo vale e quanto foi pago](imagens/investimentos.png)

Quanto a sua carteira vale hoje. Em cada ativo, a barra é o valor de hoje e o traço branco é quanto você pagou.

- **Importar B3** lê as planilhas da Área do Investidor.
- **Atualizar cotações** busca os preços mais recentes.
- Mais abaixo ficam a renda fixa a vencer, a comparação com o CDI e o Ibovespa e os dividendos de cada mês.

### Rendimentos

![Rendimentos dos cofrinhos no mês](imagens/rendimentos.png)

Quanto o seu dinheiro rendeu no mês, em cofrinhos, renda fixa e dividendos.

O rendimento dos cofrinhos é uma estimativa, feita com a taxa de cada um. O lápis muda o nome, a taxa e o dono. O dinheiro de um cofrinho de outra pessoa não entra nas suas somas.

## Tags

![Tags do mês, da que mais pesou à que menos pesou](imagens/tags.png)

Clique nas suas iniciais e em **Tags**. Uma tag diz com o que você gastou ou de onde recebeu. O clique em uma abre os lançamentos dela.

A meta e a tag são coisas diferentes: a **meta** diz de qual balde o dinheiro sai, e a **tag** diz com o que foi. Um jantar pode ter a meta Prazeres e a tag Alimentação.

## Configurações

![Configurações, com a divisão da renda entre os baldes](imagens/configuracoes.png)

Clique nas suas iniciais e em **Configurações**. São três partes:

- **Metas:** informe a sua renda e quanto dela vai para cada balde, em % ou em reais. Quando as entradas do mês passam dessa renda, os limites acompanham.
- **Regras:** uma regra dá meta e tag a todo lançamento com o mesmo nome. Se duas combinam, vale a primeira da lista.
- **Preferências e conexões:** bancos conectados, dia em que o mês começa, seu nome e a situação dos dados e a versão do app.

## Rotina sugerida

**Toda semana**

1. Clique nas setas para buscar dados novos.
2. Abra as novidades e veja o que chegou.
3. Resolva as pendências, no menu das iniciais.
4. Em Transações, classifique o que está sem meta.

**Todo mês**

1. Em Recorrência, veja se alguma conta fixa não chegou.
2. No Orçamento, compare os baldes com os limites e ajuste o que não faz mais sentido.
3. Se você investe na B3, importe as planilhas novas.
4. Faça um backup, com `npm run backup`. Ele é criptografado com a mesma senha do app.

## Atualizar o app

![Janela com a versão nova e o que muda](imagens/atualizacao.png)

Quando há uma versão nova, esta janela abre sozinha. **Atualizar agora** faz tudo: guarda uma cópia dos seus dados, baixa, prepara e abre o app de novo. Não feche o terminal enquanto isso.

**Depois** fecha a janela, e a atualização fica nas pendências. Se algo falhar, o app volta para a versão anterior e mostra o motivo.

Em **Configurações › Preferências e conexões › Versão do app**, veja se você está na última versão, verifique na hora ou desligue o aviso.

## Atalhos

| Tecla | O que faz |
|---|---|
| `1` | Início |
| `2` | Transações |
| `3` | Orçamento |
| `4` | Saldos |
| `5` | Faturas |
| `6` | Investimentos |
| `7` | Dívidas |
| `8` | Tags |
| `9` | Configurações |
| `0` | Rendimentos |
| `[` e `]` | Mês anterior e próximo mês |
| `Alt + ←` e `Alt + →` | Voltar e avançar entre telas. Os botões laterais do mouse fazem o mesmo. |
| `?` | Lista de atalhos |
| `Esc` | Fecha a janela aberta |

## Palavras que o app usa

| Palavra | O que quer dizer |
|---|---|
| Balde ou meta | Uma parte da renda, com um limite para gastar ou um alvo para investir |
| Tag | Com o que você gastou ou de onde recebeu |
| Cofrinho | Dinheiro separado dentro de uma conta, que rende |
| Guardado | O que foi para os cofrinhos |
| Investido | O que foi para ações, fundos e renda fixa |
| Transferência | Dinheiro que só mudou de conta sua. Não conta como entrada nem como gasto. |
| Recorrente | Conta que se repete e que você confirmou |
| Esporádico | Os outros gastos |
