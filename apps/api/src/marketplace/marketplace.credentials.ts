import { HttpStatus, Injectable } from '@nestjs/common';
import type { MarketplaceChannel } from '@kommex/contracts';
import { and, eq } from 'drizzle-orm';

import { domainProblem } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { marketplaceApps } from '../database/schema';
import { openSecret } from './marketplace-secret';
import { mercadoLivreAppFromEnvironment, type MercadoLivreApp } from './mercado-livre';
import { shopeeAppFromEnvironment, type ShopeeApp } from './shopee';
import type { AmazonApp } from './amazon';

@Injectable()
export class MarketplaceCredentials {
  constructor(private readonly database: DatabaseService) {}

  async mercadoLivreApp(organizationId: string): Promise<MercadoLivreApp> {
    const row = await this.appRow(organizationId, 'MERCADO_LIVRE');
    if (row) {
      return {
        clientId: row.clientId,
        clientSecret: this.readSecret(row.clientSecret),
        redirectUri: row.redirectUri,
      };
    }
    const fallback = mercadoLivreAppFromEnvironment();
    if (!fallback) {
      throw domainProblem(
        'MARKETPLACE_NOT_CONFIGURED',
        'Cadastre o aplicativo do Mercado Livre em APIs.',
        HttpStatus.CONFLICT,
      );
    }
    return fallback;
  }

  async shopeeApp(organizationId: string): Promise<ShopeeApp> {
    const row = await this.appRow(organizationId, 'SHOPEE');
    if (row) {
      return {
        partnerId: row.clientId,
        partnerKey: this.readSecret(row.clientSecret),
        redirectUri: row.redirectUri,
        host: (row.apiHost ?? 'https://partner.shopeemobile.com').replace(/\/$/, ''),
      };
    }
    const fallback = shopeeAppFromEnvironment();
    if (!fallback) {
      throw domainProblem(
        'MARKETPLACE_NOT_CONFIGURED',
        'Cadastre o aplicativo da Shopee em APIs.',
        HttpStatus.CONFLICT,
      );
    }
    return fallback;
  }

  async amazonApp(organizationId: string): Promise<AmazonApp> {
    const row = await this.appRow(organizationId, 'AMAZON');
    if (!row?.apiHost) {
      throw domainProblem(
        'MARKETPLACE_NOT_CONFIGURED',
        'Cadastre o aplicativo da Amazon em APIs.',
        HttpStatus.CONFLICT,
      );
    }
    return {
      clientId: row.clientId,
      clientSecret: this.readSecret(row.clientSecret),
      applicationId: row.apiHost,
      redirectUri: row.redirectUri,
    };
  }

  private async appRow(organizationId: string, channel: MarketplaceChannel) {
    const [row] = await this.database.db
      .select()
      .from(marketplaceApps)
      .where(
        and(eq(marketplaceApps.organizationId, organizationId), eq(marketplaceApps.channel, channel)),
      )
      .limit(1);
    return row ?? null;
  }

  private readSecret(sealed: string): string {
    try {
      return openSecret(sealed);
    } catch {
      throw domainProblem(
        'MARKETPLACE_NOT_CONFIGURED',
        'A chave do aplicativo não pôde ser lida. Cadastre o aplicativo novamente em APIs.',
        HttpStatus.CONFLICT,
      );
    }
  }
}
