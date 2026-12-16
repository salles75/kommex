'use client';

import {
  IconArchive,
  IconArrowBackUp,
  IconBasket,
  IconBook,
  IconBoxMultiple,
  IconBuildingStore,
  IconBuildingWarehouse,
  IconCamera,
  IconChartBar,
  IconChevronLeft,
  IconChevronRight,
  IconCreditCard,
  IconGauge,
  IconHelp,
  IconKey,
  IconKeyboard,
  IconLayoutDashboard,
  IconNotes,
  IconPackage,
  IconPercentage,
  IconPrinter,
  IconReceipt,
  IconSearch,
  IconShield,
  IconShoppingCart,
  IconTruck,
  IconUsers,
  IconWallet,
  IconWorld,
} from '@tabler/icons-react';
import { useMemo, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/fields';
import { Card } from '@/components/ui/page';
import { cn } from '@/lib/styles';

interface Topic {
  id: string;
  group: string;
  title: string;
  where: string;
  summary: string;
  purpose: string;
  points: string[];
  steps: string[];
  words?: Array<{ term: string; meaning: string }>;
  shortcuts?: Array<{ where: string; items: Array<{ key: string; text: string }> }>;
}

const GROUPS = ['Balcão', 'Loja', 'Depósito', 'Canais', 'Gestão'] as const;

const GROUP_LOOK: Record<(typeof GROUPS)[number], { tile: string; chip: string; bar: string }> = {
  Balcão: {
    tile: 'bg-success-soft text-success',
    chip: 'border-transparent bg-success-soft text-success',
    bar: 'bg-success',
  },
  Loja: {
    tile: 'bg-primary-soft text-primary',
    chip: 'border-transparent bg-primary-soft text-primary',
    bar: 'bg-primary',
  },
  Depósito: {
    tile: 'bg-warning-soft text-warning',
    chip: 'border-transparent bg-warning-soft text-warning',
    bar: 'bg-warning',
  },
  Canais: {
    tile: 'bg-primary-soft text-primary',
    chip: 'border-transparent bg-primary-soft text-primary',
    bar: 'bg-primary',
  },
  Gestão: {
    tile: 'bg-surface-subtle text-foreground',
    chip: 'border-transparent bg-surface-subtle text-foreground',
    bar: 'bg-foreground/25',
  },
};

const TOPIC_ICON: Record<string, typeof IconBook> = {
  pdv: IconBuildingStore,
  atalhos: IconKeyboard,
  caixa: IconWallet,
  vendas: IconShoppingCart,
  inicio: IconLayoutDashboard,
  clientes: IconUsers,
  financas: IconCreditCard,
  produtos: IconPackage,
  fornecedores: IconTruck,
  precos: IconPercentage,
  estoque: IconBoxMultiple,
  compras: IconBasket,
  devolucoes: IconArrowBackUp,
  wms: IconBuildingWarehouse,
  anuncios: IconWorld,
  'vendas-canal': IconReceipt,
  metricas: IconGauge,
  inteligencia: IconChartBar,
  camera: IconCamera,
  apis: IconKey,
  fiscal: IconReceipt,
  relatorios: IconChartBar,
  empresa: IconBuildingStore,
  impressoras: IconPrinter,
  funcoes: IconShield,
  usuarios: IconUsers,
  backup: IconArchive,
  auditoria: IconNotes,
  duvidas: IconHelp,
};

const TOPICS: Topic[] = [
  {
    id: 'pdv',
    group: 'Balcão',
    title: 'PDV',
    where: 'Menu PDV',
    summary: 'É o balcão: a tela de atender quem está na loja.',
    purpose: 'Serve para achar o produto, montar a venda e receber na hora. A lista dos pedidos fica em Vendas, depois que a venda é confirmada.',
    points: [
      'A busca aceita nome ou código. Se aparecer um produto só, ele entra no carrinho.',
      'O total da direita é uma prévia. Preço, estoque e crédito são confirmados quando a venda fecha.',
      'À vista pode ser para Consumidor. A prazo precisa de um cliente cadastrado, porque o restante vira conta a receber.',
      'Com o caixa aberto, a venda sai do depósito daquele terminal. Sem turno, venda em dinheiro não confirma.',
      'As teclas do balcão, do caixa e do fiscal estão no assunto Atalhos.',
    ],
    steps: [
      'Abra o turno em Caixa.',
      'Busque os produtos e monte o carrinho.',
      'Escolha o cliente se for a prazo ou se a nota precisar do nome.',
      'Feche a venda, informe dinheiro, PIX ou cartão, e confirme.',
    ],
    words: [
      { term: 'À vista', meaning: 'Dinheiro, PIX e cartão precisam cobrir o total. O troco sai só do dinheiro.' },
      { term: 'A prazo', meaning: 'O que não foi pago agora fica para receber. Sem cliente, essa venda não segue.' },
    ],
  },
  {
    id: 'atalhos',
    group: 'Balcão',
    title: 'Atalhos',
    where: 'PDV, Caixa e Fiscal',
    summary: 'É o mapa das teclas que o operador usa sem o mouse.',
    purpose:
      'Serve para vender, receber e achar um pedido com o teclado. Cada tecla vale na tela em que está escrita. Uma janela aberta, como pagamento ou confirmação, fica com o teclado até fechar.',
    points: [
      'F1 a F12, Esc, Enter, Ctrl e Alt funcionam mesmo com o cursor dentro de um campo.',
      'D, +, − e Delete só valem com a linha da grade em foco. Dentro de um campo, de um botão ou de uma lista, a tecla continua sendo a do próprio controle.',
      'Lançar um item devolve o cursor à busca e limpa o campo, esteja o cursor em preço, quantidade, desconto, cliente, depósito, no botão Lançar ou na grade. Isso vale ao bipar, ao dar Enter, ao clicar em Lançar, ao repetir o último item e ao escolher na lista.',
      'Fora do lançamento, o cursor não volta sozinho. Fechar uma janela, tirar item ou concluir a venda só devolve à busca com o foco automático ligado, e não tira você de um campo que esteja usando. Desligado, nesses casos só F2 ou Esc voltam à busca.',
      'Com a busca vazia, a seta para cima entra na grade. Se a busca está mostrando produtos, as setas andam nessa lista.',
      'No PDV, Ctrl+R repete o item e o navegador deixa de recarregar a página. Nas outras telas, Ctrl+R continua recarregando.',
      'No PDV, Ctrl+S e Ctrl+P ficam sem efeito, para o navegador não salvar nem imprimir a página no meio da venda.',
      'Depósito, cliente, som, teclado numérico e foco automático escolhidos no balcão ficam guardados neste computador.',
    ],
    steps: [
      'Abra o PDV. F2 deixa o cursor na busca, pronto para o leitor.',
      'Bipe o produto. Item comum entra com quantidade 1 e o cursor volta à busca.',
      'Para peso ou volume (KG, G, L, ML), digite a quantidade e pressione Enter. Se o preço de tabela está vazio ou zero, o preço vem primeiro.',
      '↑ e ↓ escolhem o item. + e − mudam a quantidade. D abre o desconto da linha. Delete pede para tirar.',
      'Alt+1 abre o dinheiro com troco. Enter confirma quando o valor cobre a venda.',
    ],
    words: [
      { term: '3*código', meaning: 'Lança só esse item na quantidade escrita antes do asterisco. Exemplo: 3*789 entra três unidades daquele código.' },
      { term: '*5', meaning: 'Guarda a quantidade 5 para o próximo item. Depois do lançamento, a quantidade volta a 1.' },
      { term: 'Item pesado', meaning: 'Unidade KG, G, L ou ML. O cursor vai para Quantidade e o Enter lança.' },
      { term: 'Preço variável', meaning: 'Produto com preço vazio ou zero. O cursor vai para Preço. Enter segue para a quantidade quando a unidade também pede.' },
    ],
    shortcuts: [
      {
        where: 'PDV · venda',
        items: [
          { key: 'F1', text: 'Abre esta lista de atalhos na tela do balcão.' },
          { key: 'F2', text: 'Coloca o cursor na busca de produto.' },
          { key: 'F3', text: 'Abre a lista de clientes. O mesmo que Alt+C.' },
          { key: 'F4', text: 'Abre o desconto do item selecionado. Sem item selecionado, abre o desconto da venda. O desconto é em percentual, até o limite já cadastrado.' },
          { key: 'F5', text: 'Pede confirmação para tirar o item selecionado. Sem seleção, pede o último. Enter confirma e Esc volta.' },
          { key: 'F6', text: 'Abre a quantidade do item selecionado. Sem seleção, abre a quantidade do painel.' },
          { key: 'F7', text: 'Reimprime o último cupom.' },
          { key: 'F8', text: 'Abre sangria ou suprimento, com o caixa aberto e com permissão.' },
          { key: 'F9', text: 'Pede confirmação para cancelar a venda. Venda já reservada segue o cancelamento da função. Venda ainda no balcão é limpa da tela.' },
          { key: 'F10', text: 'Abre o pagamento. Com o pagamento aberto, confirma a venda quando o total está coberto.' },
          { key: 'F12', text: 'Abre o caixa se estiver fechado, ou pede o fechamento se já houver turno. Respeita a permissão.' },
          { key: 'Esc', text: 'Volta o cursor para a busca. Durante a edição de quantidade ou desconto da linha, volta para a linha sem perder o lugar.' },
          { key: 'Enter', text: 'Na busca, lança o produto encontrado. Em Preço ou Quantidade, lança o item que está esperando e volta à busca. Na linha, entra na quantidade. Dentro do campo da linha, confirma e volta para a linha.' },
          { key: 'Alt+1', text: 'Dinheiro com troco. Abre o valor recebido vazio e com o cursor nele.' },
          { key: 'Alt+2', text: 'Dinheiro sem troco. Preenche o valor exato da venda.' },
          { key: 'Alt+3', text: 'Pix. Preenche o valor da venda no Pix.' },
          { key: 'Alt+4', text: 'Cartão de crédito, no valor da venda.' },
          { key: 'Alt+5', text: 'Cartão de débito, no valor da venda. O cupom guarda débito separado do crédito.' },
          { key: 'Alt+E', text: 'Coloca a venda em espera e libera a tela. Com o balcão vazio, abre a lista. Os números 1 a 9 retomam a venda daquela posição.' },
          { key: 'Alt+N', text: 'Emite a nota e deixa o recebimento para o caixa.' },
          { key: 'Alt+C', text: 'Abre o cliente. O último cliente escolhido volta na venda seguinte.' },
          { key: 'Alt+D', text: 'Abre o depósito, quando o turno não trava o depósito do terminal. O último depósito escolhido volta na venda seguinte.' },
          { key: 'Ctrl+R', text: 'Repete o último item lançado. Item comum entra de novo. Item pesado ou sem preço pede a quantidade ou o preço outra vez.' },
          { key: 'Ctrl+Z', text: 'Desfaz o último lançamento de item. Pagamento e emissão ficam como estão.' },
          { key: 'Alt+P', text: 'Abre as pendências de sincronização, só para leitura: quantos itens faltam, o aviso e as pré-vendas deste caixa.' },
          { key: 'Alt+M', text: 'Liga ou silencia o som. O bip de item lido e o bip de erro ficam baixos. A escolha fica neste computador.' },
          { key: 'Alt+K', text: 'Oculta ou mostra o teclado numérico da lateral. No lugar dele aparece o último item lido, em tamanho grande.' },
        ],
      },
      {
        where: 'PDV · grade, com a linha selecionada',
        items: [
          { key: '↑', text: 'Seleciona o item anterior. A linha fica com a borda de foco. Da busca vazia, a primeira seta para cima entra na grade pelo último item.' },
          { key: '↓', text: 'Seleciona o próximo item.' },
          { key: '+', text: 'Aumenta 1 na quantidade do item selecionado. Vale também no mais do teclado numérico do computador.' },
          { key: '−', text: 'Diminui 1 na quantidade do item selecionado, até 1.' },
          { key: 'D', text: 'Abre o desconto da linha, com o campo selecionado. Enter aplica e volta para a linha. Esc volta sem sair da lista.' },
          { key: 'Delete', text: 'Pede para tirar o item selecionado. Enter tira. Esc cancela e a linha continua selecionada.' },
        ],
      },
      {
        where: 'PDV · pagamento aberto',
        items: [
          { key: '1', text: 'Dinheiro, quando o cursor está fora do valor.' },
          { key: '2', text: 'Cartão, quando o cursor está fora do valor.' },
          { key: '3', text: 'Pix, quando o cursor está fora do valor.' },
          { key: 'Setas', text: 'Trocam a forma, mesmo com o cursor no valor.' },
          { key: 'Enter', text: 'Com uma parte paga, preenche o restante na forma seguinte e o recebimento continua aberto. Com o total coberto, confirma a venda.' },
          { key: 'F10', text: 'O mesmo que Enter neste recebimento.' },
          { key: 'Esc', text: 'Fecha o recebimento. Com o foco automático ligado, o cursor volta à busca. A venda continua no balcão.' },
          { key: 'Ctrl+1', text: 'Preenche R$ 10,00 no dinheiro recebido.' },
          { key: 'Ctrl+2', text: 'Preenche R$ 20,00.' },
          { key: 'Ctrl+5', text: 'Preenche R$ 50,00.' },
          { key: 'Ctrl+0', text: 'Preenche R$ 100,00.' },
          { key: 'Ctrl+E', text: 'Preenche o valor exato que ainda falta, depois de cartão e Pix.' },
        ],
      },
      {
        where: 'Caixa',
        items: [
          { key: 'F1', text: 'Coloca o cursor na busca da pré-venda.' },
          { key: 'F3', text: 'Abre os terminais, com permissão.' },
          { key: 'F4', text: 'Abre o suprimento, com o turno aberto e com permissão.' },
          { key: 'F6', text: 'Abre a sangria, com o turno aberto e com permissão.' },
          { key: 'F8', text: 'Coloca o cursor na busca da pré-venda.' },
          { key: 'F9', text: 'Pede o fechamento do turno, com o caixa aberto e com permissão.' },
          { key: 'F10', text: 'Envia o recebimento que está na tela.' },
          { key: 'Esc', text: 'Limpa o texto da busca da pré-venda.' },
        ],
      },
      {
        where: 'Fiscal',
        items: [
          { key: 'F2', text: 'Coloca o cursor na busca do pedido para emitir a nota.' },
          { key: 'Ctrl+K', text: 'O mesmo que F2. A busca do navegador fica de lado nesta tela.' },
        ],
      },
    ],
  },
  {
    id: 'caixa',
    group: 'Balcão',
    title: 'Caixa',
    where: 'Mais · Operação · Caixa',
    summary: 'É o controle do dinheiro físico da gaveta.',
    purpose: 'Serve para saber quanto entrou, quanto saiu e se o valor contado no fim do dia fecha com o esperado.',
    points: [
      'Terminal é o caixa, com um nome que a equipe reconheça, como Caixa 1. Ele fica ligado a um depósito.',
      'Turno é o período em que esse caixa está aberto. Fundo de troco é o dinheiro que já estava na gaveta, antes da primeira venda.',
      'Suprimento coloca dinheiro depois, como troco trazido do banco. Sangria tira dinheiro, como o valor levado ao cofre. Os dois pedem um motivo.',
      'No fechamento conta só o dinheiro. PIX e cartão não estão na gaveta.',
    ],
    steps: [
      'Crie o terminal e escolha o depósito, se ainda não existir.',
      'Abra o turno e informe o fundo de troco.',
      'Durante o dia, registre suprimento ou sangria quando o dinheiro entrar ou sair.',
      'No fim, conte as notas e moedas e feche com esse valor.',
    ],
    words: [
      { term: 'Esperado', meaning: 'Fundo, mais suprimentos, mais dinheiro das vendas, menos sangrias e menos troco.' },
      { term: 'Contado', meaning: 'O que a pessoa contou na gaveta na hora de fechar.' },
      { term: 'Diferença', meaning: 'Sobra, se contou mais. Falta, se contou menos.' },
    ],
  },
  {
    id: 'vendas',
    group: 'Balcão',
    title: 'Vendas',
    where: 'Menu Vendas',
    summary: 'É a lista dos pedidos da loja.',
    purpose: 'Serve para acompanhar o que já foi vendido, o que ainda é rascunho e em que ponto está cada pedido.',
    points: [
      'Rascunho ainda pode ser ajustado. Ele não reservou estoque e não cobrou o cliente.',
      'Confirmada já vale: a quantidade fica reservada. Em separação, o depósito está juntando os itens. Enviada já saiu. Cancelada não segue.',
      'O preço gravado na confirmação permanece. Mudar a tabela depois não reescreve uma venda já confirmada.',
    ],
    steps: [
      'Abra Vendas e procure pelo número, cliente ou situação.',
      'Abra o pedido para ver itens, depósito e total.',
      'Ajuste só o que ainda estiver em rascunho. Pedido confirmado segue para separação, nota ou cancelamento, conforme a função permitir.',
    ],
    words: [
      { term: 'Canal', meaning: 'De onde veio a venda: balcão, pedido da loja ou marketplace.' },
      { term: 'Reservado', meaning: 'A quantidade ficou separada para esse pedido e deixa de aparecer como livre.' },
    ],
  },
  {
    id: 'inicio',
    group: 'Loja',
    title: 'Início',
    where: 'Menu Início',
    summary: 'É o painel do dia.',
    purpose: 'Serve para ver, numa olhada, como foram as vendas e o que pede atenção. Os números vêm das outras telas. Esta não recalcula preço nem estoque.',
    points: [
      'Se um número parecer estranho, abra Vendas, Estoque ou Finanças para ver o detalhe.',
    ],
    steps: [
      'Abra Início ao chegar.',
      'Leia os cartões do dia.',
      'Entre na tela indicada quando precisar agir.',
    ],
  },
  {
    id: 'clientes',
    group: 'Loja',
    title: 'Clientes',
    where: 'Menu Clientes',
    summary: 'É o cadastro de quem compra.',
    purpose: 'Serve para guardar nome, documento, endereço e o limite de compra a prazo. No PDV, esse cadastro é o campo Cliente.',
    points: [
      'Cliente ativo pode comprar. Inativo ou bloqueado não segue na venda.',
      'Limite vazio significa que não há teto. Limite preenchido é conferido quando a venda a prazo é confirmada. Rascunho não consome esse limite.',
      'O CEP de oito dígitos completa rua e cidade. Consultar CNPJ busca a razão social pública. Confira antes de salvar.',
    ],
    steps: [
      'Abra Clientes e toque em novo, ou procure quem já existe.',
      'Preencha nome, documento e endereço.',
      'Salve. A pessoa passa a aparecer na venda.',
    ],
  },
  {
    id: 'financas',
    group: 'Loja',
    title: 'Finanças',
    where: 'Menu Finanças',
    summary: 'É a lista do que ainda falta receber e do que ainda falta pagar.',
    purpose: 'Serve para cobrar o cliente e pagar o fornecedor sem abrir pedido por pedido.',
    points: [
      'A tela separa o que vence hoje do que já passou da data.',
      'Venda a prazo confirmada gera a conta do cliente. Compra recebida pode gerar a conta do fornecedor.',
      'Baixar um título registra o pagamento. Não muda o preço da venda nem o saldo do estoque.',
    ],
    steps: [
      'Abra Finanças e veja o que vence hoje e o que está atrasado.',
      'Abra o título para ver a origem.',
      'Baixe quando o dinheiro entrar ou sair.',
    ],
  },
  {
    id: 'produtos',
    group: 'Loja',
    title: 'Produtos',
    where: 'Mais · Cadastros · Produtos',
    summary: 'É o catálogo do que a loja vende.',
    purpose: 'Serve para o balcão, o estoque e a nota acharem o mesmo item, com nome, código, preço e dados fiscais.',
    points: [
      'Nome, código de barras e unidade são o que a equipe usa na busca.',
      'NCM, CFOP e impostos vêm do contador. O sistema guarda o que foi cadastrado e não inventa a regra.',
      'Embalagem, como fardo ou caixa, vende várias unidades. O fator diz quantas saem do estoque.',
      'Produto inativo some do balcão.',
    ],
    steps: [
      'Abra Produtos e crie o item, ou edite um que já existe.',
      'Preencha nome, código e preço. Complete o fiscal com o que o contador passou.',
      'Salve. O produto passa a aparecer na busca do PDV.',
    ],
  },
  {
    id: 'fornecedores',
    group: 'Loja',
    title: 'Fornecedores',
    where: 'Mais · Cadastros · Fornecedores',
    summary: 'É o cadastro de quem vende para a loja.',
    purpose: 'Serve para a compra e a nota de entrada saberem de quem a mercadoria veio.',
    points: [
      'CEP e CNPJ funcionam como no cliente: o CEP completa o endereço e a consulta do CNPJ traz a razão social pública.',
    ],
    steps: [
      'Abra Fornecedores e cadastre nome, documento e contato.',
      'Salve.',
      'Use esse cadastro ao criar uma compra.',
    ],
  },
  {
    id: 'precos',
    group: 'Loja',
    title: 'Preços',
    where: 'Mais · Cadastros · Preços',
    summary: 'São as tabelas de preço da loja.',
    purpose: 'Serve para ter varejo, atacado ou promoção, cada um com seu valor e sua vigência. Na venda, a loja escolhe o preço que vale naquele momento.',
    points: [
      'Cada item da lista guarda o preço do produto. Um cliente pode usar uma lista própria.',
      'A tela mostra a prévia. A confirmação grava o preço daquele instante. Uma tabela nova não reescreve venda já confirmada.',
    ],
    steps: [
      'Crie a lista e escolha o tipo: varejo, atacado ou promoção.',
      'Informe o preço de cada produto e a vigência.',
      'Deixe a lista ativa. A venda passa a usá-la quando ela for a tabela daquele cliente ou da loja.',
    ],
  },
  {
    id: 'estoque',
    group: 'Depósito',
    title: 'Estoque',
    where: 'Menu Estoque',
    summary: 'É onde se vê quanto tem de cada produto e em qual depósito.',
    purpose: 'Serve para consultar o saldo e entender por que ele mudou. O número não se corrige digitando por cima.',
    points: [
      'O saldo muda com um movimento: venda confirmada, compra recebida, devolução, transferência concluída ou contagem lançada.',
      'Disponível é o que ainda pode ser vendido. O reservado para um pedido deixa de contar como livre.',
      'No topo ficam Saldos, Depósitos, Localizações, Transferências, Contagens e Importar NF-e. Depósito é o lugar. Localização é o endereço dentro dele.',
      'Transferência em rascunho não mexe no saldo. Concluir tira da origem e coloca no destino.',
    ],
    steps: [
      'Abra Estoque, em Saldos, e escolha o depósito.',
      'Para mudar de lugar, abra Transferências e conclua quando a mercadoria tiver saído e chegado.',
      'Para corrigir a prateleira, abra Contagens, confira e lance.',
    ],
    words: [
      { term: 'Disponível', meaning: 'O que ainda pode ser vendido.' },
      { term: 'Movimento', meaning: 'Cada entrada ou saída. É o histórico que explica o saldo.' },
    ],
  },
  {
    id: 'compras',
    group: 'Depósito',
    title: 'Compras',
    where: 'Mais · Operação · Compras',
    summary: 'É o pedido que a loja faz ao fornecedor.',
    purpose: 'Serve para registrar o que foi comprado. O estoque só aumenta quando a mercadoria é recebida.',
    points: [
      'Rascunho ainda pode ser ajustado. Nada entra na prateleira nesse momento.',
      'Receber confirma que a mercadoria chegou e lança a entrada no depósito da compra.',
      'Importar NF-e lê o arquivo que o fornecedor mandou e monta o rascunho. O arquivo sozinho não dá entrada.',
    ],
    steps: [
      'Crie a compra ou importe o XML da nota.',
      'Confira fornecedor, itens e quantidades. Ligue ao cadastro o item que não foi reconhecido.',
      'Receba quando a mercadoria entrar.',
    ],
  },
  {
    id: 'devolucoes',
    group: 'Depósito',
    title: 'Devoluções',
    where: 'Mais · Operação · Devoluções',
    summary: 'É o registro do que volta: do cliente para a loja, ou da loja para o fornecedor.',
    purpose: 'Serve para devolver a quantidade certa e só então mexer no estoque.',
    points: [
      'O rascunho só anota a intenção. Cancelar o rascunho não mexe no saldo.',
      'Confirmar devolução de venda devolve o produto ao depósito daquela venda.',
      'Confirmar devolução de compra tira a quantidade, porque a mercadoria sai para o fornecedor.',
    ],
    steps: [
      'Escolha a venda ou a compra de origem.',
      'Informe a quantidade que volta.',
      'Confirme quando a mercadoria tiver entrado ou saído de fato.',
    ],
  },
  {
    id: 'wms',
    group: 'Depósito',
    title: 'WMS',
    where: 'Mais · Operação · WMS',
    summary: 'É o trabalho dentro do galpão, depois que a venda já existe.',
    purpose: 'Serve para achar o produto no endereço certo, separar o pedido e conferir antes de enviar. Aqui não se cria a venda e não se digita um saldo novo.',
    points: [
      'O saldo aparece por endereço, lote e validade. Sai primeiro o que vence antes.',
      'Cada tarefa mostra o pedido, o depósito e quem está responsável.',
      'O estoque já foi reservado na confirmação da venda. Concluir a separação avança o pedido.',
    ],
    steps: [
      'Abra a tarefa do pedido.',
      'Separe a quantidade no endereço indicado.',
      'Confira e conclua. O pedido segue para a expedição.',
    ],
    words: [
      { term: 'Separação', meaning: 'Juntar, no endereço certo, a quantidade do pedido.' },
      { term: 'Lote e validade', meaning: 'O grupo da mercadoria e o dia em que ela vence.' },
    ],
  },
  {
    id: 'anuncios',
    group: 'Canais',
    title: 'Anúncios',
    where: 'Marketplace · Anúncios',
    summary: 'É a publicação do produto do estoque no Mercado Livre, na Shopee ou na Amazon.',
    purpose: 'Serve para vender o mesmo item fora da loja, sem criar um saldo separado. O disponível do Kommex é o que segue para o anúncio.',
    points: [
      'O cadastro pede canal, produto, título, preço, detalhes e uma revisão. O último botão é Cadastrar.',
      'A conta do canal precisa estar conectada. Sem isso, o anúncio não publica.',
      'A tela mostra a tarifa e quanto sobra para a loja. A primeira foto é a capa.',
    ],
    steps: [
      'Escolha o canal e confira se a conta está conectada.',
      'Busque o produto do estoque. A busca pede pelo menos duas letras.',
      'Escreva título e descrição como o comprador vai ler, informe o preço e a foto.',
      'Revise e cadastre.',
    ],
    words: [
      { term: 'O vendedor recebe', meaning: 'O preço do anúncio menos a tarifa daquele canal.' },
    ],
  },
  {
    id: 'vendas-canal',
    group: 'Canais',
    title: 'Vendas do canal',
    where: 'Marketplace · Vendas',
    summary: 'É a lista dos pedidos pagos que chegaram do Mercado Livre, da Shopee ou da Amazon.',
    purpose: 'Serve para ver a venda do canal já ligada ao pedido do Kommex, pelo código do produto.',
    points: [
      'Cada linha mostra o canal, o número de lá e o pedido correspondente aqui.',
      'A situação é a do pedido do Kommex: rascunho, confirmado, reservado, em separação, enviado ou cancelado.',
      'Buscar vendas puxa o que foi pago. O Kommex também consulta sozinho de tempos em tempos.',
    ],
    steps: [
      'Conecte as lojas em APIs.',
      'Abra Marketplace e depois Vendas.',
      'Use Buscar vendas se a lista estiver vazia.',
      'Abra o pedido do Kommex para separar ou acompanhar.',
    ],
  },
  {
    id: 'metricas',
    group: 'Canais',
    title: 'Métricas',
    where: 'Marketplace · Métricas',
    summary: 'É o resultado das vendas que já entraram pelos canais.',
    purpose: 'Serve para ver, no período escolhido, o faturamento, os pedidos, o custo da mercadoria e a tarifa estimada.',
    points: [
      'O período pode ser hoje, 7, 14 ou 30 dias.',
      'O custo vem do cadastro do produto. Sem custo, a margem não fecha.',
      'A tarifa é a da tabela publicada. A tela também mostra o anúncio ativo que não vendeu no período.',
    ],
    steps: [
      'Abra Marketplace e depois Métricas.',
      'Escolha o período.',
      'Leia os cartões. Se um número estiver incompleto, complete o custo do produto.',
    ],
  },
  {
    id: 'inteligencia',
    group: 'Canais',
    title: 'Inteligência de mercado',
    where: 'Marketplace · Inteligência',
    summary: 'É a consulta de preço no mercado, antes de anunciar.',
    purpose: 'Serve para ver o menor, a média e o maior preço da pesquisa, e a margem do seu preço depois da tarifa.',
    points: [
      'A busca usa o nome como o comprador escreveria. Um produto do cadastro pode preencher nome, custo e preço.',
      'A margem usa o preço e o custo informados, menos a tarifa publicada.',
    ],
    steps: [
      'Escreva o produto ou escolha um item do cadastro.',
      'Informe o custo e o preço que pretende anunciar, se ainda estiverem vazios.',
      'Consulte e leia os preços e a margem.',
    ],
  },
  {
    id: 'apis',
    group: 'Canais',
    title: 'APIs',
    where: 'Marketplace · APIs',
    summary: 'É a ligação entre o Kommex e a conta da loja no canal.',
    purpose: 'Serve para autorizar a publicação. Sem essa ligação, o anúncio não sai.',
    points: [
      'Mercado Livre pede App ID e Secret key. Shopee pede Partner ID e Partner Key. Amazon pede o Client ID, o Client Secret e o ID do aplicativo do Seller Central.',
      'A senha fica guardada e não volta para esta tela. Se ela mudou no canal, cole a nova. Se não mudou, deixe em branco.',
      'O endereço de retorno precisa ser o mesmo cadastrado no aplicativo do canal.',
    ],
    steps: [
      'Crie o aplicativo no painel do canal e copie o número e a senha.',
      'Cole aqui, confira o endereço de retorno e salve.',
      'Conecte a loja. A pessoa autoriza no site do canal e volta para o Kommex.',
    ],
  },
  {
    id: 'fiscal',
    group: 'Gestão',
    title: 'Fiscal',
    where: 'Mais · Gestão · Fiscal',
    summary: 'É a emissão do documento da venda.',
    purpose: 'Serve para tirar a NFC-e, o cupom de quem compra no balcão, ou a NF-e, a nota para outra empresa ou para uma venda que será despachada.',
    points: [
      'Só entram pedidos confirmados, em separação ou enviados.',
      'A emissão usa os dados da Empresa e do produto. O que falta aparece antes de emitir.',
      'NFC-e é o cupom do consumidor. O CPF é opcional e o cancelamento vale 30 minutos. NF-e pede destinatário completo. O cancelamento vale 24 horas.',
      'Enquanto a empresa estiver em homologação, a autorização ainda não é a nota oficial da SEFAZ.',
    ],
    steps: [
      'Confirme a venda antes, no PDV ou em Vendas.',
      'Em Fiscal, escolha o pedido e o tipo de documento.',
      'Emita e leia a situação.',
      'Imprima a via ou cancele, se a função permitir e o prazo ainda valer.',
    ],
    words: [
      { term: 'NFC-e', meaning: 'Cupom de quem compra no balcão ou na entrega local.' },
      { term: 'NF-e', meaning: 'Nota para outra empresa, venda online ou despacho por transportadora.' },
      { term: 'Homologação', meaning: 'Ambiente de teste. A nota ainda não vale na SEFAZ.' },
    ],
  },
  {
    id: 'relatorios',
    group: 'Gestão',
    title: 'Relatórios',
    where: 'Mais · Gestão · Relatórios',
    summary: 'É a leitura separada em Financeiro, Estoque e Curva ABC.',
    purpose: 'Serve para ver vendas e valores de um período, o que cada funcionário vendeu, o saldo atual, o que entrou ou saiu do estoque e quais produtos mais vendem.',
    points: [
      'Financeiro mostra vendas confirmadas, canceladas, o total, o ticket e a lista por dia e por funcionário.',
      'A comissão do funcionário é o valor vendido no período vezes o percentual gravado nele, em Usuários.',
      'Estoque mostra a quantidade de agora. Entradas e saídas respeitam o período escolhido.',
      'Abaixo do mínimo usa o saldo atual. Não cria compra nem transferência.',
      'Curva ABC classifica os produtos vendidos: A até 80%, B até 95% e C o restante. Dá para filtrar depósito, vendedor e canal. Categoria e marca são uma busca: digite e escolha o nome.',
      'O período vai de uma data até outra, no máximo 366 dias.',
      'Excel e PDF usam o mesmo período e os mesmos filtros. A busca digitada na lista não entra no arquivo.',
    ],
    steps: [
      'Abra Relatórios e escolha Financeiro, Estoque ou Curva ABC.',
      'Use Hoje, Ontem, 7 dias, 30 dias ou informe De e Até.',
      'No estoque e na Curva ABC, pesquise o produto pelo nome ou pelo SKU na lista já carregada.',
      'Use Excel ou PDF para levar o relatório. A data sai como DD/MM/AAAA.',
    ],
  },
  {
    id: 'empresa',
    group: 'Gestão',
    title: 'Empresa',
    where: 'Mais · Sistema · Empresa',
    summary: 'É o cadastro de quem emite.',
    purpose: 'Serve para a nota, o cupom e os relatórios usarem o nome, o documento, o endereço e o regime certos.',
    points: [
      'Preencha CNPJ, inscrição, cidade e UF. Sem isso, a emissão fiscal avisa que falta dado.',
      'CFOP e impostos do item continuam no produto, definidos com o contador.',
    ],
    steps: [
      'Abra Empresa.',
      'Confira nome, documento, endereço e regime.',
      'Salve. As próximas notas usam esses dados.',
    ],
  },
  {
    id: 'impressoras',
    group: 'Gestão',
    title: 'Impressoras',
    where: 'Mais · Sistema · Impressoras',
    summary: 'É o destino do cupom depois do pagamento.',
    purpose: 'Serve para o papel sair na térmica, em vez de abrir só na tela.',
    points: [
      'Com o endereço de rede da impressora, o cupom sai na hora.',
      'Sem destino configurado, a nota abre na tela para imprimir pelo computador.',
    ],
    steps: [
      'Cadastre a impressora e o destino.',
      'Faça uma venda de teste no PDV.',
      'Confira se o cupom saiu no papel certo.',
    ],
  },
  {
    id: 'camera',
    group: 'Gestão',
    title: 'Câmera',
    where: 'Mais · Sistema · Câmera',
    summary: 'É a câmera deste computador usada para ler código de barras.',
    purpose: 'Serve para escolher qual câmera lê o código, quando há mais de uma.',
    points: [
      'Um leitor USB continua digitando no campo. Ele não passa por esta tela.',
      'O Windows precisa permitir o uso da câmera. A escolha fica neste computador.',
    ],
    steps: [
      'Toque em Procurar câmeras e permita o acesso do Windows.',
      'Escolha a câmera e toque em Usar esta câmera.',
      'Teste a leitura com um código.',
    ],
  },
  {
    id: 'funcoes',
    group: 'Gestão',
    title: 'Funções',
    where: 'Mais · Sistema · Funções',
    summary: 'É o pacote do que uma pessoa pode fazer.',
    purpose: 'Serve para o caixa vender e abrir gaveta, e para só quem deve emitir nota, ver relatório ou mexer em usuário.',
    points: [
      'A função só marca o que a pessoa pode fazer. A comissão fica no cadastro da pessoa, não aqui.',
      'Se um botão não aparece, a função desta pessoa não inclui aquela ação.',
      'A função de proprietário permanece protegida, para a empresa não ficar sem acesso.',
    ],
    steps: [
      'Crie a função com um nome claro, como Caixa ou Estoque.',
      'Marque só o que essa pessoa precisa fazer.',
      'Atribua a função em Usuários.',
    ],
  },
  {
    id: 'usuarios',
    group: 'Gestão',
    title: 'Usuários',
    where: 'Mais · Sistema · Usuários',
    summary: 'É o acesso de cada pessoa.',
    purpose: 'Serve para o administrador criar o acesso de cada pessoa e corrigir nome, e-mail e senha, inclusive os dele.',
    points: [
      'No cadastro entram nome, e-mail, senha inicial e uma função já criada em Funções.',
      'Nome, e-mail e senha podem ser alterados depois. A função do proprietário permanece.',
      'A comissão é o percentual desta pessoa. Em Relatórios, Financeiro multiplica por ele as vendas confirmadas do período. Em branco, não há comissão.',
      'Desligar um usuário tira o acesso. O histórico do que ele fez permanece.',
    ],
    steps: [
      'Crie a função em Funções, se ela ainda não existir.',
      'Em Usuários, cadastre nome, e-mail, senha e escolha essa função.',
      'Para corrigir, edite nome e e-mail ou use Alterar senha.',
    ],
  },
  {
    id: 'backup',
    group: 'Gestão',
    title: 'Backup',
    where: 'Mais · Sistema · Backup',
    summary: 'É uma cópia da empresa para uma emergência.',
    purpose: 'Serve para guardar os dados ao trocar de computador. Não é o modo de atualizar os outros caixas: eles recebem os dados ao entrar na mesma empresa, pela rede.',
    points: [
      'O arquivo fica no computador de quem gerou.',
      'Ele pode incluir senhas protegidas e o certificado, quando o fiscal está marcado.',
    ],
    steps: [
      'Marque o que precisa guardar.',
      'Gere o arquivo e guarde fora deste computador.',
      'Use a cópia só para restaurar, não no dia a dia.',
    ],
  },
  {
    id: 'auditoria',
    group: 'Gestão',
    title: 'Auditoria',
    where: 'Mais · Sistema · Auditoria',
    summary: 'É o histórico de quem fez o quê, e quando.',
    purpose: 'Serve para achar uma mudança, como abertura de caixa, confirmação de venda ou alteração de cadastro, sem apagar o passado.',
    points: [
      'Cada linha mostra a ação, a pessoa e o momento.',
      'Não é um relatório de vendas. Para totais, use Relatórios.',
    ],
    steps: [
      'Abra Auditoria.',
      'Escolha o tipo, como venda, estoque ou caixa, ou busque pelo que aconteceu.',
      'Leia a linha: quando, quem e o que mudou.',
    ],
  },
  {
    id: 'duvidas',
    group: 'Gestão',
    title: 'O botão ?',
    where: 'Ao lado de campos complicados',
    summary: 'É a explicação do campo, sem sair da tela.',
    purpose: 'Serve para lembrar o que aquele campo é, de onde vem o valor e o que acontece se ficar vazio.',
    points: [
      'Passe o mouse ou foque o botão. O texto fica ao lado do campo.',
      'Caixa, PDV, Fiscal, Relatórios e as ligações dos marketplaces já usam esse botão.',
      'Se o botão de salvar não aparece, a trava é a função da pessoa, não a explicação.',
    ],
    steps: [
      'Ache o ? ao lado do campo.',
      'Leia o texto antes de preencher.',
      'Se ainda faltar contexto, abra o assunto desta tela neste manual.',
    ],
  },
];

function subscribeToHash(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function topicIdFromHash(): string {
  const id = window.location.hash.slice(1);
  return TOPICS.some((topic) => topic.id === id) ? id : 'pdv';
}

export default function HelpPage(): React.ReactNode {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>('Todos');
  const selectedId = useSyncExternalStore(subscribeToHash, topicIdFromHash, () => 'pdv');
  const needle = query.trim().toLocaleLowerCase('pt-BR');

  const visible = useMemo(
    () =>
      TOPICS.filter((topic) => {
        if (group !== 'Todos' && topic.group !== group) return false;
        if (!needle) return true;
        const blob = [
          topic.title,
          topic.group,
          topic.where,
          topic.summary,
          topic.purpose,
          ...topic.points,
          ...(topic.steps ?? []),
          ...(topic.words ?? []).flatMap((word) => [word.term, word.meaning]),
          ...(topic.shortcuts ?? []).flatMap((group) => [
            group.where,
            ...group.items.flatMap((item) => [item.key, item.text]),
          ]),
        ]
          .join(' ')
          .toLocaleLowerCase('pt-BR');
        return blob.includes(needle);
      }),
    [group, needle],
  );

  const selected = visible.find((topic) => topic.id === selectedId) ?? visible[0] ?? null;
  const index = selected ? visible.findIndex((topic) => topic.id === selected.id) : -1;

  function open(id: string) {
    window.history.replaceState(null, '', `#${id}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }

  const selectedLook = lookOf(selected?.group);
  const SelectedIcon = selected ? (TOPIC_ICON[selected.id] ?? IconBook) : IconBook;
  const groupsInView = GROUPS.filter((item) => visible.some((topic) => topic.group === item));

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#0c3f48] text-white">
              <IconBook className="size-6" stroke={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-3xl font-semibold tracking-[-0.04em]">Manual</h1>
              <p className="mt-1 max-w-xl text-sm text-muted">
                Cada assunto explica o que a tela é, para que serve e como usar.
              </p>
            </div>
          </div>
          <div className="relative w-full lg:max-w-sm">
            <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input
              id="help-search"
              aria-label="Procurar no manual"
              className="pl-9"
              value={query}
              placeholder="sangria, nota, prazo"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {['Todos', ...GROUPS].map((item) => {
            const count = item === 'Todos' ? TOPICS.length : TOPICS.filter((topic) => topic.group === item).length;
            const active = group === item;
            return (
              <button
                key={item}
                type="button"
                className={cn(
                  'inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-surface text-muted hover:border-primary/25 hover:text-foreground',
                )}
                aria-pressed={active}
                onClick={() => setGroup(item)}
              >
                {item}
                <span className={cn('text-xs', active ? 'text-primary' : 'text-muted')}>{count}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="lg:hidden">
          <Select
            aria-label="Assunto"
            value={selected?.id ?? ''}
            onChange={(event) => open(event.target.value)}
          >
            {visible.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.group} · {topic.title}
              </option>
            ))}
          </Select>
        </div>
        <nav
          className="hidden max-h-[calc(100dvh-8rem)] overflow-auto rounded-2xl border border-border bg-surface p-3 shadow-card lg:sticky lg:top-4 lg:block"
          aria-label="Assuntos"
        >
          {visible.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted">Nenhum assunto com essa palavra.</p>
          ) : (
            groupsInView.map((item) => (
              <div key={item} className="mt-4 first:mt-0">
                <p className="px-2.5 pb-1.5 text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">
                  {item}
                </p>
                <ul className="space-y-0.5">
                  {visible
                    .filter((topic) => topic.group === item)
                    .map((topic) => {
                      const active = topic.id === selected?.id;
                      const TopicIcon = TOPIC_ICON[topic.id] ?? IconBook;
                      return (
                        <li key={topic.id}>
                          <button
                            type="button"
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm',
                              active
                                ? 'bg-primary-soft font-semibold text-primary'
                                : 'text-foreground hover:bg-surface-subtle',
                            )}
                            aria-current={active ? 'true' : undefined}
                            onClick={() => open(topic.id)}
                          >
                            <TopicIcon className="size-4 shrink-0" stroke={1.75} aria-hidden="true" />
                            <span className="min-w-0 truncate">{topic.title}</span>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))
          )}
        </nav>

        {selected ? (
          <Card className="overflow-hidden">
            <div className={cn('h-1.5', selectedLook.bar)} />
            <article>
              <header className="border-b border-border px-5 py-5 sm:px-6">
                <div className="flex items-start gap-4">
                  <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', selectedLook.tile)}>
                    <SelectedIcon className="size-6" stroke={1.75} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', selectedLook.chip)}>
                        {selected.group}
                      </span>
                      <span className="text-xs text-muted">{selected.where}</span>
                    </div>
                    <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">{selected.title}</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{selected.summary}</p>
                  </div>
                </div>
              </header>

              <div className="space-y-6 px-5 py-5 sm:px-6">
                <section>
                  <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">Para que serve</h3>
                  <p className="mt-3 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-3 text-sm leading-6">
                    {selected.purpose}
                  </p>
                </section>

                <section>
                  <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">O que você encontra</h3>
                  <ul className="mt-3 space-y-2">
                    {selected.points.map((point) => (
                      <li
                        key={point}
                        className="flex gap-3 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-3 text-sm leading-6"
                      >
                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                {selected.steps ? (
                  <section>
                    <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">Como usar</h3>
                    <ol className="mt-3">
                      {selected.steps.map((step, stepIndex) => (
                        <li key={step} className="relative flex gap-3 pb-4 last:pb-0">
                          {stepIndex < selected.steps!.length - 1 ? (
                            <span className="absolute top-7 bottom-0 left-[13px] w-px bg-border" aria-hidden="true" />
                          ) : null}
                          <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-on-primary">
                            {stepIndex + 1}
                          </span>
                          <span className="pt-0.5 text-sm leading-6">{step}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}

                {selected.shortcuts ? (
                  <section className="space-y-5">
                    <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">Todas as teclas</h3>
                    {selected.shortcuts.map((group) => (
                      <div key={group.where}>
                        <h4 className="text-sm font-semibold">{group.where}</h4>
                        <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border">
                          {group.items.map((item) => (
                            <li key={`${group.where}-${item.key}`} className="flex gap-3 bg-surface px-3.5 py-3">
                              <span className="w-20 shrink-0 pt-0.5 text-sm font-semibold text-primary">{item.key}</span>
                              <span className="text-sm leading-6">{item.text}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </section>
                ) : null}

                {selected.words ? (
                  <section>
                    <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">Palavras</h3>
                    <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                      {selected.words.map((word) => (
                        <div key={word.term} className="rounded-xl border border-border bg-surface px-3.5 py-3">
                          <dt className="text-sm font-semibold text-primary">{word.term}</dt>
                          <dd className="mt-1 text-sm leading-5 text-muted">{word.meaning}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-4 sm:px-6">
                <Button
                  variant="secondary"
                  className="px-4"
                  disabled={index <= 0}
                  onClick={() => index > 0 && open(visible[index - 1]!.id)}
                >
                  <IconChevronLeft className="size-4" aria-hidden="true" />
                  Anterior
                </Button>
                <p className="text-xs font-medium text-muted">
                  {index + 1} de {visible.length}
                </p>
                <Button
                  className="px-4"
                  disabled={index < 0 || index >= visible.length - 1}
                  onClick={() => index >= 0 && index < visible.length - 1 && open(visible[index + 1]!.id)}
                >
                  Próximo
                  <IconChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </article>
          </Card>
        ) : (
          <Card className="px-6 py-16 text-center">
            <p className="text-sm font-medium">Nenhum assunto com essa palavra.</p>
            <p className="mt-1 text-sm text-muted">Tente o nome da tela, como caixa, nota ou estoque.</p>
          </Card>
        )}
      </div>
    </div>
  );
}

function lookOf(group: string | undefined): (typeof GROUP_LOOK)[keyof typeof GROUP_LOOK] {
  if (group && group in GROUP_LOOK) return GROUP_LOOK[group as keyof typeof GROUP_LOOK];
  return GROUP_LOOK.Gestão;
}
