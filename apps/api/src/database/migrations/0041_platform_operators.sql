-- Operadores do painel do criador. Não entra na réplica da loja.
CREATE TABLE platform_operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL,
  email varchar(254) NOT NULL,
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_operators_email_lower_ck CHECK (email = lower(email))
);

CREATE UNIQUE INDEX platform_operators_email_uq ON platform_operators (email);
