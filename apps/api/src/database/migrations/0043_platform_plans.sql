-- Planos vendidos no site e o plano de cada empresa. Só o painel do sistema grava.
-- Não entram na réplica da loja nem no backup.
CREATE TABLE platform_plans (
  tier varchar(16) PRIMARY KEY,
  description varchar(400) NOT NULL DEFAULT '',
  features text[] NOT NULL DEFAULT '{}',
  monthly_price numeric(12, 2),
  annual_price numeric(12, 2),
  monthly_discount_kind varchar(8),
  monthly_discount_value numeric(12, 2),
  annual_discount_kind varchar(8),
  annual_discount_value numeric(12, 2),
  featured boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_plans_tier_ck CHECK (tier IN ('prata', 'ouro', 'diamante')),
  CONSTRAINT platform_plans_prices_ck CHECK (
    (monthly_price IS NULL OR monthly_price >= 0) AND (annual_price IS NULL OR annual_price >= 0)
  ),
  CONSTRAINT platform_plans_active_price_ck CHECK (
    NOT active OR monthly_price IS NOT NULL OR annual_price IS NOT NULL
  ),
  CONSTRAINT platform_plans_monthly_discount_ck CHECK (
    (monthly_discount_kind IS NULL AND monthly_discount_value IS NULL)
    OR (
      monthly_price IS NOT NULL
      AND monthly_discount_value >= 0
      AND (
        (monthly_discount_kind = 'percent' AND monthly_discount_value <= 100)
        OR (monthly_discount_kind = 'amount' AND monthly_discount_value <= monthly_price)
      )
    )
  ),
  CONSTRAINT platform_plans_annual_discount_ck CHECK (
    (annual_discount_kind IS NULL AND annual_discount_value IS NULL)
    OR (
      annual_price IS NOT NULL
      AND annual_discount_value >= 0
      AND (
        (annual_discount_kind = 'percent' AND annual_discount_value <= 100)
        OR (annual_discount_kind = 'amount' AND annual_discount_value <= annual_price)
      )
    )
  ),
  CONSTRAINT platform_plans_features_ck CHECK (cardinality(features) <= 20)
);

CREATE UNIQUE INDEX platform_plans_featured_uq ON platform_plans ((true)) WHERE featured;

INSERT INTO platform_plans (tier, description, features) VALUES
  (
    'prata',
    'Para organizar o balcão, o estoque e o financeiro do dia a dia.',
    ARRAY['Pedidos de venda', 'PDV com atalhos de teclado', 'Caixa e devoluções',
          'Produtos, preços, compras e fornecedores', 'Clientes e finanças']
  ),
  (
    'ouro',
    'Para lojas que emitem nota fiscal, organizam depósito e vendem online.',
    ARRAY['WMS (endereçamento de estoque)', 'Fiscal: NF-e e NFC-e', 'Relatórios',
          'Marketplaces: Mercado Livre, Shopee e Amazon']
  ),
  (
    'diamante',
    'Para equipes que precisam de gestão completa de acessos e rotinas da loja.',
    ARRAY['Usuários, funções e permissões', 'Auditoria e backup', 'Impressoras e câmera',
          'Manual integrado']
  );

CREATE TABLE platform_subscriptions (
  organization_id uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  plan_tier varchar(16) NOT NULL REFERENCES platform_plans (tier),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX platform_subscriptions_plan_idx ON platform_subscriptions (plan_tier);

ALTER TABLE platform_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_subscriptions ENABLE ROW LEVEL SECURITY;
