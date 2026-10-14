import { sql, type SQL } from 'drizzle-orm';

export async function queueMarketplaceStock(
  tx: { execute: (query: SQL) => Promise<unknown> },
  organizationId: string,
  productId: string,
): Promise<void> {
  await tx.execute(sql`
    insert into marketplace_stock_outbox (organization_id, product_id, queued_at)
    select ${organizationId}, ${productId}, now()
    where exists (
      select 1
      from marketplace_listings
      where organization_id = ${organizationId}
        and product_id = ${productId}
    )
    on conflict (organization_id, product_id)
    do update set queued_at = now()
  `);
}
