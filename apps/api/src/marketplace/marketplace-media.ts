import { HttpStatus, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { domainProblem } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { marketplaceMedia } from '../database/schema';
import { LISTING_IMAGE_MAX_BYTES, assertPublicImageUrl, decodeListingJpeg, sniffListingImage } from './marketplace-image';

@Injectable()
export class MarketplaceMedia {
  constructor(private readonly database: DatabaseService) {}

  async save(organizationId: string, content: string): Promise<{ id: string }> {
    const bytes = decodeListingJpeg(content);
    const [saved] = await this.database.db
      .insert(marketplaceMedia)
      .values({ organizationId, byteSize: bytes.length, bytes })
      .returning({ id: marketplaceMedia.id });
    if (!saved) {
      throw domainProblem('MARKETPLACE_IMAGE', 'Não foi possível guardar a foto.', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return saved;
  }

  async bytes(organizationId: string, id: string): Promise<Buffer> {
    const [row] = await this.database.db
      .select({ bytes: marketplaceMedia.bytes })
      .from(marketplaceMedia)
      .where(and(eq(marketplaceMedia.organizationId, organizationId), eq(marketplaceMedia.id, id)))
      .limit(1);
    if (!row) {
      throw domainProblem('MARKETPLACE_IMAGE', 'A foto não foi encontrada. Envie o arquivo de novo.', HttpStatus.NOT_FOUND);
    }
    return Buffer.isBuffer(row.bytes) ? row.bytes : Buffer.from(row.bytes);
  }

  async checkLink(raw: string): Promise<{ url: string }> {
    const url = await assertPublicImageUrl(raw);
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!response || response.status < 200 || response.status >= 300) {
      throw domainProblem(
        'MARKETPLACE_IMAGE',
        'Não consegui abrir essa foto. O link precisa começar com https:// e mostrar a imagem direto, sem pedir senha.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const type = response.headers.get('content-type') ?? '';
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > LISTING_IMAGE_MAX_BYTES) {
      throw domainProblem('MARKETPLACE_IMAGE', 'Essa foto passa de 2 MB. Use uma menor ou envie o arquivo, que o sistema reduz.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > LISTING_IMAGE_MAX_BYTES || !sniffListingImage(type, bytes)) {
      throw domainProblem('MARKETPLACE_IMAGE', 'Esse link não é uma foto JPG, PNG, GIF ou WebP de até 2 MB.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    return { url: url.toString() };
  }
}
