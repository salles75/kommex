'use client';

import {
  IconArchive,
  IconArrowBackUp,
  IconBasket,
  IconBook,
  IconBoxMultiple,
  IconBuildingStore,
  IconBuildingWarehouse,
  IconChartBar,
  IconChevronLeft,
  IconChevronRight,
  IconCreditCard,
  IconGauge,
  IconHelp,
  IconKey,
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
  points: string[];
  steps?: string[];
  words?: Array<{ term: string; meaning: string }>;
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
  inteligencia: IconGauge,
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
    summary: 'A tela de atender quem está na frente: achar o produto, montar a venda e receber.',
    points: [
      'PDV significa ponto de venda, o balcão. Ele não é a lista de pedidos. A lista fica em Vendas, depois que a venda é confirmada.',
      'A busca lê o catálogo salvo neste caixa. Um código com um único produto entra no carrinho sozinho. *3 antes do código lança 3 unidades. F8 abre o pagamento: 1 dinheiro, 2 cartão, 3 pix, e as setas trocam a forma. O troco aparece quando o dinheiro passa do total. F10 só fecha quando a soma cobre a venda. Esc fecha o pagamento ou limpa o carrinho que ainda não foi reservado. A aba de cupons troca na hora, sem recarregar a página.',
      'No carrinho, embalagem troca a unidade de venda, como fardo ou caixa. Quantidade é o quanto sai do estoque. Desconto é percentual da linha. Preço é o valor daquela linha. O total da direita é uma prévia.',
      'Quem confirma preço, estoque e crédito é a loja, no momento de fechar. Se o desconto passar do teto da sua função, a linha para nesse teto, salvo quando a função pode ultrapassar.',
      'Depósito é de onde o produto sai. Com o caixa aberto, ele fica travado no depósito daquele terminal. Venda de balcão em dinheiro sem turno aberto não confirma.',
      'Cliente pode ficar como Consumidor na venda à vista. Na venda a prazo, escolha a pessoa cadastrada. Sem cliente, a venda a prazo não segue, porque o restante vira conta a receber.',
      'Orçamento imprime a proposta sem confirmar a venda e sem mexer no estoque. Cupom reimprime a última venda confirmada nesta tela. Atualizar recarrega produto, preço e saldo.',
      'A NFC-e sai no caixa, depois do pagamento, só para consumidor final em venda presencial ou entrega local. Despacho por correio ou transportadora, e cliente com inscrição de revenda, usam NF-e no pedido. A emissão em homologação ainda não é a nota oficial da SEFAZ.',
    ],
    steps: [
      'Abra o turno em Caixa, no terminal do depósito certo.',
      'Busque o produto e monte o carrinho.',
      'Escolha o cliente se a venda for a prazo ou se a nota precisar do nome.',
      'Toque em Fechar venda, informe dinheiro, PIX e cartão, e confirme.',
      'No caixa, depois do pagamento, emita a NFC-e. O CPF na nota é opcional. Cliente empresa com inscrição de revenda, ou venda que será despachada, fica no pedido e emite NF-e.',
    ],
    words: [
      { term: 'À vista', meaning: 'Dinheiro, PIX e cartão precisam cobrir o total. O troco sai só do dinheiro.' },
      { term: 'A prazo', meaning: 'O que não foi pago agora fica no contas a receber. Sem cliente, a venda a prazo não segue.' },
      { term: 'Desconto', meaning: 'Percentual da venda. Cada item para no teto da função, salvo quando a função pode passar desse teto.' },
    ],
  },
  {
    id: 'caixa',
    group: 'Balcão',
    title: 'Caixa',
    where: 'Mais · Operação · Caixa',
    summary: 'Controla o dinheiro da gaveta. Terminal é o caixa físico. Turno é o período em que ele está aberto.',
    points: [
      'Primeiro crie o terminal e dê um nome que a equipe reconheça, como Caixa 1. Ele fica amarrado a um depósito. As vendas desse ponto saem desse depósito.',
      'Abrir turno pede o fundo de troco: o dinheiro que já está na gaveta antes da primeira venda. Esse valor não é venda.',
      'A venda de balcão em dinheiro só entra com o turno aberto nesse mesmo depósito. Sem turno, o PDV avisa e não confirma.',
      'Suprimento coloca dinheiro na gaveta depois da abertura, como troco trazido do banco. Sangria tira dinheiro, como um pagamento ou o valor levado ao cofre. A sangria não pode passar do que o sistema entende que está na gaveta. Os dois pedem um motivo curto.',
      'Fechar turno pede só o dinheiro contado. PIX e cartão não entram nessa conta, porque não estão na gaveta. O sistema grava o esperado, o contado e a diferença.',
      'Diferença positiva é sobra. Diferença negativa é falta. O histórico guarda os turnos, com fundo, esperado, contado e diferença. O esperado nasce no fechamento.',
    ],
    steps: [
      'Crie o terminal e escolha o depósito, se ainda não existir.',
      'Abra o turno e informe o fundo de troco.',
      'Durante o dia, registre suprimento ou sangria quando o dinheiro entrar ou sair da gaveta.',
      'No fim, conte as notas e moedas e feche o turno com esse valor.',
    ],
    words: [
      { term: 'Fundo de troco', meaning: 'Dinheiro que já está na gaveta antes da primeira venda.' },
      { term: 'Suprimento', meaning: 'Dinheiro que entra depois, como troco trazido do banco.' },
      { term: 'Sangria', meaning: 'Dinheiro que sai. Não pode passar do que o sistema entende que está na gaveta.' },
      { term: 'Esperado', meaning: 'Fundo, mais suprimentos, mais dinheiro das vendas, menos sangrias e menos troco. Nasce no fechamento.' },
      { term: 'Contado', meaning: 'O que a pessoa contou na gaveta na hora de fechar.' },
    ],
  },
  {
    id: 'vendas',
    group: 'Balcão',
    title: 'Vendas',
    where: 'Menu Vendas',
    summary: 'A lista dos pedidos da loja, do balcão e dos canais, com número, cliente, depósito, situação e total.',
    points: [
      'Cada pedido é um documento. Rascunho ainda pode ser ajustado: não reservou estoque e não cobrou o cliente.',
      'Confirmada já vale. A quantidade reservada deixa de aparecer como livre. Em separação, o depósito está juntando os itens. Enviada já saiu. Cancelada não segue.',
      'O preço gravado na confirmação permanece. Mudar a tabela de preço depois não reescreve uma venda já confirmada.',
      'Pedido do backoffice segue Orçamento, Pedido, Confirmação, NF-e e Despacho. O cliente precisa de documento e endereço; contribuinte precisa de inscrição estadual; despacho precisa da transportadora. A NFC-e fica no caixa, para consumidor final sem despacho.',
    ],
    words: [
      { term: 'Canal', meaning: 'De onde veio a venda. Balcão é o PDV.' },
      { term: 'Reservado', meaning: 'A quantidade ficou separada e deixa de aparecer como livre.' },
    ],
  },
  {
    id: 'inicio',
    group: 'Loja',
    title: 'Início',
    where: 'Menu Início',
    summary: 'O resumo do dia: vendas, estoque e o que está parado.',
    points: [
      'Os números vêm da loja. Esta tela não recalcula preço, estoque nem crédito.',
      'Se um número parecer estranho, abra Vendas, Estoque ou Finanças.',
    ],
  },
  {
    id: 'clientes',
    group: 'Loja',
    title: 'Clientes',
    where: 'Menu Clientes',
    summary: 'O cadastro de quem compra, com documento, endereço, situação e o teto de compra a prazo.',
    points: [
      'Guarda nome, documento, endereço, contato e a situação. No endereço, o CEP de oito dígitos completa rua e cidade. No CNPJ, Consultar CNPJ busca a razão social pública. Confira o que voltou antes de salvar.',
      'Cliente ativo pode comprar. Inativo ou bloqueado não segue na venda, nem à vista nem a prazo.',
      'Limite vazio significa que não há teto cadastrado. Limite preenchido é conferido na confirmação da venda a prazo.',
      'Entram nessa conta os pedidos a prazo que ainda estão confirmados, reservados, em separação ou enviados. Rascunho não consome limite. A decisão acontece na confirmação, não enquanto o pedido está sendo montado.',
      'No PDV, esse cadastro é o que você escolhe no campo Cliente quando a venda não é para o consumidor sem nome.',
    ],
  },
  {
    id: 'financas',
    group: 'Loja',
    title: 'Finanças',
    where: 'Menu Finanças',
    summary: 'As contas da loja: o que o cliente ainda deve e o que a loja ainda deve ao fornecedor.',
    points: [
      'A tela separa o que vence hoje do que já passou da data. Serve para cobrar e para pagar sem procurar pedido por pedido.',
      'Venda a prazo confirmada gera o título do cliente. O valor é o da venda, não um número digitado aqui.',
      'Compra recebida pode gerar o título do fornecedor. Baixar um título registra o pagamento. Não muda o preço da venda nem o saldo do estoque.',
    ],
  },
  {
    id: 'produtos',
    group: 'Loja',
    title: 'Produtos',
    where: 'Mais · Cadastros · Produtos',
    summary: 'O catálogo: nome, código, barras, unidade, preço, fiscal e estoque mínimo.',
    points: [
      'NCM, CFOP e CST vêm do contador. O sistema guarda o cadastro e não inventa a regra do imposto.',
      'Embalagem, como fardo ou caixa, vende várias unidades. O fator diz quantas saem do estoque.',
      'Produto inativo some do balcão.',
    ],
  },
  {
    id: 'fornecedores',
    group: 'Loja',
    title: 'Fornecedores',
    where: 'Mais · Cadastros · Fornecedores',
    summary: 'Quem abastece a loja. Documento, contato e endereço.',
    points: [
      'CEP e CNPJ funcionam como no cliente.',
      'Compra e nota de entrada usam este cadastro para saber de quem a mercadoria veio.',
    ],
  },
  {
    id: 'precos',
    group: 'Loja',
    title: 'Preços',
    where: 'Mais · Cadastros · Preços',
    summary: 'Tabelas de varejo, atacado ou promoção, com vigência e situação.',
    points: [
      'Cada item da lista guarda o preço do produto. O cliente pode ter uma lista atribuída.',
      'Na venda, a loja resolve qual preço vale. A tela mostra a prévia. A confirmação usa o preço daquele momento.',
    ],
  },
  {
    id: 'estoque',
    group: 'Depósito',
    title: 'Estoque',
    where: 'Menu Estoque',
    summary: 'Onde você vê quanto tem de cada produto, em qual depósito, e por que o número mudou.',
    points: [
      'O saldo não se edita digitando um número novo. Ele muda quando existe um movimento: venda confirmada, recebimento de compra, devolução confirmada, transferência concluída ou contagem lançada.',
      'Disponível é o que ainda pode ser vendido. O que está reservado para um pedido confirmado deixa de contar como livre.',
      'Depósito é o lugar da empresa, como a loja ou o galpão. O cadastro guarda código, descrição, endereço e contato. Um depósito com saldo, reserva, caixa aberto ou operação pendente não pode ser desativado.',
      'Localização é o endereço dentro do depósito: rua, prateleira e posição. Prateleira compartilhada recebe vários produtos enquanto houver espaço. Exclusiva fica com um produto.',
      'Transferência move quantidade de um depósito para outro. O rascunho não mexe no saldo. Concluir tira da origem e coloca no destino de uma vez.',
      'Contagem serve para conferir a prateleira. Salvar guarda a conferência para olhar depois. Lançar cria o movimento que ajusta o saldo.',
    ],
    steps: [
      'Abra Estoque e escolha o depósito para ver o saldo.',
      'Para mudar de lugar, crie uma transferência e só conclua quando a mercadoria tiver saído e chegado.',
      'Para corrigir a prateleira, faça a contagem, confira e lance.',
    ],
    words: [
      { term: 'Disponível', meaning: 'O que ainda pode ser vendido. Reserva deixa de contar como livre.' },
      { term: 'Ledger', meaning: 'O livro de cada entrada e cada saída. Não existe ajuste solto de saldo.' },
    ],
  },
  {
    id: 'compras',
    group: 'Depósito',
    title: 'Compras',
    where: 'Mais · Operação · Compras',
    summary: 'O pedido que a loja faz ao fornecedor. O estoque só aumenta no recebimento.',
    points: [
      'Rascunho é o pedido ainda não recebido. Você pode ajustar itens e quantidades. Nada entra na prateleira nesse momento.',
      'Receber confirma que a mercadoria chegou e lança a entrada no depósito da compra.',
      'Importar NF-e lê o XML que o fornecedor mandou e monta essa compra em rascunho. O arquivo não dá entrada sozinho.',
      'Se um item do XML não achar o produto pelo código ou pelo código de barras, ele fica marcado para você ligar ao cadastro antes de receber.',
    ],
    steps: [
      'Crie a compra ou importe o XML da nota do fornecedor.',
      'Confira fornecedor, itens e quantidades.',
      'Receba quando a mercadoria entrar. Aí o saldo muda.',
    ],
  },
  {
    id: 'devolucoes',
    group: 'Depósito',
    title: 'Devoluções',
    where: 'Mais · Operação · Devoluções',
    summary: 'Quando o cliente devolve uma venda, ou a loja devolve uma compra ao fornecedor.',
    points: [
      'Escolha a venda ou a compra de origem e a quantidade que volta. O rascunho só registra a intenção.',
      'Confirmar a devolução de venda devolve a quantidade ao depósito daquela venda. O produto volta a ficar disponível.',
      'Confirmar a devolução de compra tira a quantidade do depósito da compra, porque a mercadoria sai para o fornecedor.',
      'Cancelar o rascunho não mexe no estoque. Sem saldo livre, a confirmação da devolução de compra não segue.',
    ],
  },
  {
    id: 'wms',
    group: 'Depósito',
    title: 'WMS',
    where: 'Mais · Operação · WMS',
    summary: 'A operação do galpão: onde o produto está, o que vence primeiro e a tarefa de separar o pedido.',
    points: [
      'WMS é o trabalho dentro do depósito, depois que a venda já existe. Aqui não se cria o pedido e não se digita um saldo novo.',
      'O saldo aparece por endereço, lote e validade. A separação segue a rota do depósito e tira primeiro o que vence antes.',
      'Cada tarefa tem número, pedido, depósito e a pessoa responsável. Começar, conferir e concluir avançam essa tarefa.',
      'Concluir a separação avança o pedido. O estoque já tinha sido reservado na confirmação da venda. A tarefa não é um ajuste livre.',
    ],
    words: [
      { term: 'Picking', meaning: 'Separar, no endereço certo, a quantidade do pedido.' },
      { term: 'Lote e validade', meaning: 'O grupo da mercadoria e o dia em que ela vence. O que vence antes sai primeiro.' },
    ],
  },
  {
    id: 'anuncios',
    group: 'Canais',
    title: 'Anúncios',
    where: 'Marketplace · Anúncios',
    summary: 'Publica o mesmo produto do estoque no Mercado Livre e na Shopee, com preço, foto e tarifa deste anúncio.',
    points: [
      'O estoque disponível do Kommex segue para o anúncio depois de venda, reserva ou recebimento. O anúncio não cria um saldo à parte.',
      'O cadastro anda em seis passos: canal, produto, título, preço, detalhes e revisão. O último botão é Cadastrar.',
      'A busca do produto pede pelo menos duas letras. Ela não abre o catálogo inteiro.',
      'Título é o nome da busca. No Mercado Livre, de 20 a 60 caracteres. Na Shopee, de 20 a 120. Descrição é o texto de dentro do anúncio, com no mínimo 20 caracteres.',
      'A primeira foto é a capa. Adicionar foto manda um arquivo do computador. Um link público https também serve. Link de computador ou de rede fechada não entra.',
      'No preço, o Kommex mostra a tarifa em porcentagem, a taxa fixa, o total e o valor que o vendedor recebe pelo item. No Mercado Livre, Clássico usa 14% e Premium usa 19%. Com a conta conectada, o percentual é trocado pelo valor da categoria, do tipo e do envio. Na Shopee ele segue a tabela publicada para vendedor CNPJ, por faixa de preço.',
      'Clássico, Premium e Grátis são tipos de anúncio do Mercado Livre. Premium destaca mais e parcela sem juros, com tarifa maior. Grátis não cobra tarifa de venda, com cota limitada.',
      'O envio do Mercado Livre entra nessa mesma consulta: levar no ponto, coleta, Flex, Full, envio próprio ou sem envio informado.',
      'Na Shopee, a comissão incide só no preço do item e já inclui a taxa de transação. O subsídio de frete publicado aparece ao lado e não é descontado dessa comissão.',
    ],
    steps: [
      'Escolha Mercado Livre ou Shopee. A conta do canal precisa estar conectada para publicar.',
      'Busque o produto do estoque e confira o saldo.',
      'Escreva o título e a descrição como o comprador vai ler.',
      'Informe o preço e leia a tarifa calculada. No Mercado Livre, complete categoria, tipo e envio para a tarifa desta seção.',
      'Coloque a foto de capa, carregue os campos da categoria e cadastre.',
    ],
    words: [
      { term: 'Categoria', meaning: 'O departamento do canal. No Mercado Livre é um código como MLB1055. Na Shopee é um número. Ela define os campos extras e, no Mercado Livre, a tarifa da seção.' },
      { term: 'O vendedor recebe', meaning: 'O preço do anúncio menos a tarifa. É o valor que o vendedor recebe por este item.' },
    ],
  },
  {
    id: 'inteligencia',
    group: 'Canais',
    title: 'Inteligência de mercado',
    where: 'Mais · Marketplace · Inteligência',
    summary: 'Mostra o tamanho da categoria, os termos buscados e, com a conta do Mercado Livre conectada, preços e vendas publicadas. A margem usa o custo que você informa.',
    points: [
      'A busca pede o nome como o comprador escreveria. Um produto do estoque pode preencher o nome. O preço e o custo podem ser digitados por cima do cadastro.',
      'A categoria e a quantidade de anúncios vêm da API pública do Mercado Livre. As categorias vizinhas mostram onde a concorrência está mais cheia.',
      'Preço, vendedor e quantidade vendida só entram com a conta do Mercado Livre conectada. A busca pública de anúncios passou a exigir autorização.',
      'A lista de mais vendidos só aparece quando o anúncio publica a quantidade. A tela não completa esse número.',
      'Clássico e Premium usam 14% e 19%. O lucro é o preço menos essa tarifa e menos o custo informado. Frete, imposto e anúncio pago ficam de fora.',
    ],
    steps: [
      'Abra Marketplace e depois Inteligência.',
      'Escreva o produto ou escolha um item do estoque.',
      'Informe o custo e o preço que pretende anunciar.',
      'Leia a categoria, os concorrentes da amostra e as duas contas de margem.',
      'Para ver preços e vendas publicadas, conecte a conta em Anúncios.',
    ],
  },
  {
    id: 'apis',
    group: 'Canais',
    title: 'APIs',
    where: 'Mais · Marketplace · APIs',
    summary: 'Onde você cola o aplicativo criado no Mercado Livre e na Shopee para a loja autorizar a publicação.',
    points: [
      'App ID e Secret key são o número e a senha do aplicativo no Mercado Livre. Partner ID e Partner Key são os equivalentes na Shopee. Você copia esses valores no painel de desenvolvedor de cada canal.',
      'A senha fica guardada e não volta para esta tela. Se trocar a senha no canal, cole a nova aqui.',
      'Endereço de retorno é o caminho para onde o canal devolve a pessoa depois de autorizar. Ele precisa ser exatamente o cadastrado no aplicativo, e o caminho continua /marketplace/callback.',
      'Endereço da Shopee fica em branco, salvo se a Shopee tiver entregue outro endereço por escrito.',
      'Depois de salvar, use conectar a conta. Sem conta conectada, o anúncio não publica e a tarifa do Mercado Livre não consulta a categoria.',
      'O ? ao lado de cada título diz de onde copiar o número e quando trocar.',
    ],
    steps: [
      'Crie o aplicativo no painel do Mercado Livre ou da Shopee e copie o número e a senha.',
      'Cole aqui, confira o endereço de retorno e salve.',
      'Conecte a loja. A pessoa autoriza no site do canal e volta para o Kommex.',
    ],
  },
  {
    id: 'fiscal',
    group: 'Gestão',
    title: 'Fiscal',
    where: 'Mais · Gestão · Fiscal',
    summary: 'Emite o documento da venda: NFC-e, o cupom do consumidor, ou NF-e, a nota para outra empresa.',
    points: [
      'O campo Pedido abre ao clique. Os cinco mais recentes aparecem primeiro e a lista rola para os anteriores. Digitar o número leva direto ao pedido. Só entram pedidos confirmados, em separação ou enviados.',
      'A emissão pede CNPJ, cidade e UF em Empresa, e NCM e CFOP no produto. ICMS, PIS e COFINS usam as alíquotas do produto. Essa memória não é o XML da SEFAZ. O documento oficial depende do provedor fiscal e do contador.',
      'NFC-e é o cupom do consumidor final no balcão ou na entrega local. O CPF é opcional e o cancelamento vale 30 minutos. Não aceita carta de correção nem despacho por transportadora. NF-e é o pedido, a venda online e a operação com transportadora: destinatário completo, impostos e, no interestadual para consumidor, DIFAL. O cancelamento vale 24 horas e a carta de correção é permitida.',
      'Depois de emitir, cada documento mostra o pedido, o cliente, a situação, o protocolo e a memória de ICMS, PIS e COFINS.',
      'Essa memória usa só as alíquotas cadastradas. É uma estimativa interna. Não é o XML da SEFAZ e não substitui o contador.',
      'Enquanto o ambiente estiver em homologação, uma autorização não é a nota oficial da SEFAZ. Documento na fila ainda espera o provedor. Documento rejeitado não marca o pedido como faturado.',
      'Cancelar a NFC-e vale por 30 minutos. Cancelar a NF-e vale por 24 horas. A carta de correção só entra em NF-e autorizada. Imprimir abre o cupom da NFC-e ou a via da NF-e.',
    ],
    steps: [
      'Confirme a venda antes, no PDV ou em Vendas.',
      'Em Fiscal, escolha o pedido e o tipo de documento.',
      'Emita e leia a situação. Se autorizar em homologação, ainda não é a nota oficial.',
      'Imprima a via ou cancele, se a função permitir e o documento estiver autorizado.',
    ],
  },
  {
    id: 'relatorios',
    group: 'Gestão',
    title: 'Relatórios',
    where: 'Mais · Gestão · Relatórios',
    summary: 'Os números do dia escolhido e a comparação dos 14 dias que terminam nele.',
    points: [
      'O campo Dia define os cartões daquele dia: vendas confirmadas, canceladas e o total. O ? ao lado explica essa diferença.',
      'Vendas por dia mostra um cartão para cada um dos 14 dias até o dia escolhido. Cada cartão traz a data, a coluna e o valor. O cartão em destaque é o dia do campo.',
      'Vendas por vendedor e por categoria usam o mesmo período. Servem para ver quem vendeu e de qual grupo de produto saiu o valor.',
      'Abaixo do mínimo lista produtos cujo saldo ficou abaixo do mínimo cadastrado no produto. É o aviso para comprar ou transferir, não um pedido automático.',
      'Comissão usa o percentual da função de quem vendeu. Exportar Excel baixa a planilha desse dia. A tela mostra os números que a loja já calculou.',
    ],
    steps: [
      'Escolha o dia.',
      'Leia os cartões do dia e o gráfico dos 14 dias.',
      'Se precisar da planilha, exporte o Excel desse mesmo dia.',
    ],
  },
  {
    id: 'empresa',
    group: 'Gestão',
    title: 'Empresa',
    where: 'Mais · Sistema · Empresa',
    summary: 'Dados de quem emite: nome, documento, inscrição, regime, endereço e contato.',
    points: ['CFOP e CST continuam no produto, definidos com o contador.'],
  },
  {
    id: 'impressoras',
    group: 'Gestão',
    title: 'Impressoras',
    where: 'Mais · Sistema · Impressoras',
    summary: 'Diz para onde o cupom vai depois do pagamento.',
    points: [
      'Com o IP da térmica na rede, porta 9100, o cupom sai na hora. Com o QZ Tray aberto neste computador, a NFC-e vai em ESC/POS para a impressora ImpressoraTermica, bobina de 80 mm, e o papel é cortado. Sem destino, a nota abre na tela.',
    ],
  },
  {
    id: 'funcoes',
    group: 'Gestão',
    title: 'Funções',
    where: 'Mais · Sistema · Funções',
    summary: 'O pacote do que uma pessoa pode fazer.',
    points: [
      'Vender, abrir caixa, emitir nota, ver relatório, mexer em usuário. Cada empresa cria as funções do próprio time.',
      'A função também carrega o teto de desconto e a comissão.',
      'O proprietário permanece protegido para a empresa não ficar sem acesso.',
      'Se um botão não aparece, a função desta pessoa não inclui aquela ação.',
    ],
  },
  {
    id: 'usuarios',
    group: 'Gestão',
    title: 'Usuários',
    where: 'Mais · Sistema · Usuários',
    summary: 'Cada pessoa entra com o próprio e-mail e recebe uma função.',
    points: [
      'A comissão dessa função entra no relatório de vendas.',
      'Desligar um usuário tira o acesso. O histórico do que ele fez permanece.',
    ],
  },
  {
    id: 'backup',
    group: 'Gestão',
    title: 'Backup',
    where: 'Mais · Sistema · Backup',
    summary: 'Cópia da empresa para uma emergência, como trocar de computador. Não serve para atualizar os outros computadores.',
    points: [
      'O arquivo fica no computador de quem gerou. Ele contém os dados marcados, inclusive senhas protegidas e o certificado quando o fiscal está marcado.',
      'Os outros computadores da mesma rede recebem os dados sozinhos, ao entrar na mesma empresa.',
    ],
  },
  {
    id: 'auditoria',
    group: 'Gestão',
    title: 'Auditoria',
    where: 'Mais · Sistema · Auditoria',
    summary: 'Quem fez o quê, e quando.',
    points: ['Abertura de caixa, confirmação de venda, mudança de cadastro. Serve para achar a mudança sem apagar o passado.'],
  },
  {
    id: 'duvidas',
    group: 'Gestão',
    title: 'O botão ?',
    where: 'Ao lado de campos complicados',
    summary: 'Explica o campo sem sair da tela.',
    points: [
      'Passe o mouse ou foque o botão. O texto diz o que o campo é, o que ele faz e de onde vem o valor.',
      'Caixa, PDV, Fiscal, Relatórios e as APIs dos marketplaces já usam esse botão.',
      'Se a função não deixa salvar, a trava é a permissão.',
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
          ...topic.points,
          ...(topic.steps ?? []),
          ...(topic.words ?? []).flatMap((word) => [word.term, word.meaning]),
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
                Um assunto de cada vez. Escolha a área ou procure pela palavra da rotina.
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
                  <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">Nesta tela</h3>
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
                    <h3 className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted uppercase">Passo a passo</h3>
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
