ALTER TABLE sales_orders
  ADD COLUMN cash_session_id uuid;

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_cash_session_tenant_fk
  FOREIGN KEY (organization_id, cash_session_id)
  REFERENCES cash_sessions (organization_id, id);
