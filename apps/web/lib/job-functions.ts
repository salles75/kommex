export const permissionGroups: Array<{
  label: string;
  items: Array<{ id: string; label: string }>;
}> = [
  {
    label: 'Cadastros e preços',
    items: [
      { id: 'catalog.privileged_fields', label: 'Alterar campos restritos de produtos' },
      { id: 'catalog.delete', label: 'Excluir produtos' },
      { id: 'customers.privileged_fields', label: 'Alterar campos restritos de clientes' },
      { id: 'suppliers.privileged_fields', label: 'Alterar campos restritos de fornecedores' },
      { id: 'pricing.write', label: 'Criar e alterar tabelas de preço' },
      { id: 'pricing.discount.override', label: 'Autorizar desconto acima do limite' },
    ],
  },
  {
    label: 'Vendas e caixa',
    items: [
      { id: 'sales.cancel', label: 'Cancelar vendas' },
      { id: 'cash.session', label: 'Abrir e fechar o próprio caixa' },
      { id: 'cash.movement', label: 'Registrar sangria e suprimento' },
      { id: 'cash.session.any', label: 'Usar o caixa de outro operador' },
      { id: 'returns.close', label: 'Concluir devoluções' },
    ],
  },
  {
    label: 'Estoque',
    items: [
      { id: 'inventory.adjust', label: 'Ajustar saldo de estoque' },
      { id: 'inventory.locations.write', label: 'Criar e alterar localizações' },
      { id: 'inventory.transfers.close', label: 'Concluir transferências' },
      { id: 'inventory.count', label: 'Registrar contagem de estoque' },
    ],
  },
  {
    label: 'Compras e expedição',
    items: [
      { id: 'purchases.status', label: 'Alterar status de compras' },
      { id: 'purchases.nfe.import', label: 'Importar NF-e de compra' },
      { id: 'wms.picking.create', label: 'Criar separação' },
      { id: 'wms.picking.execute', label: 'Executar separação' },
      { id: 'wms.picking.cancel', label: 'Cancelar separação' },
      { id: 'wms.shipment.create', label: 'Criar expedição' },
    ],
  },
  {
    label: 'Marketplace',
    items: [{ id: 'marketplace.manage', label: 'Administrar Mercado Livre e Shopee' }],
  },
  {
    label: 'Fiscal, financeiro e gestão',
    items: [
      { id: 'fiscal.issue', label: 'Emitir documento fiscal' },
      { id: 'fiscal.cancel', label: 'Cancelar documento fiscal' },
      { id: 'finance.settle', label: 'Baixar títulos' },
      { id: 'reports.read', label: 'Ver relatórios' },
      { id: 'audit.read', label: 'Ver auditoria' },
      { id: 'users.manage', label: 'Gerenciar usuários e funções' },
      { id: 'organization.write', label: 'Alterar dados da empresa' },
    ],
  },
];
