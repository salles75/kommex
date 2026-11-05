import { HttpStatus, Injectable } from '@nestjs/common';
import {
  CreatePrinterRequest,
  PrintDocument,
  PrintQuoteRequest,
  PrinterPaper,
  PrinterRole,
  UpdatePrinterRequest,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, ne } from 'drizzle-orm';

import { DomainError } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  customers,
  fiscalDocuments,
  organizations,
  printers,
  products,
  salePayments,
  salesOrderItems,
  salesOrders,
  users,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { can } from '../identity/permissions';
import { resolveUnitPrice } from '../pricing/price-resolve';
import { decideSaleUnitPrice, quoteSaleUnitPrice } from '../pricing/sale-price';
import { assertNetworkHost, assertSystemPrinterName, listHostPrinters, printOnHostPrinter, printOnNetworkPrinter } from './host-printers';
import { renderPaymentSlip } from './payment-slip';
import { renderPrintText } from './render-print-text';

@Injectable()
export class PrintingService {
  constructor(private readonly database: DatabaseService) {}

  async list(organizationId: string) {
    const rows = await this.database.db
      .select()
      .from(printers)
      .where(eq(printers.organizationId, organizationId))
      .orderBy(printers.role, printers.name);
    return rows.map(serializePrinter);
  }

  async create(principal: AuthenticatedUser, input: CreatePrinterRequest) {
    return this.database.db.transaction(async (tx) => {
      const created = (
        await tx
          .insert(printers)
          .values({
            organizationId: principal.organizationId,
            name: input.name,
            role: input.role,
            paper: input.paper,
            copies: input.copies ?? 1,
            isDefault: false,
            systemName: cleanSystemName(input.systemName),
            networkHost: cleanNetworkHost(input.networkHost),
            networkPort: input.networkPort ?? 9100,
          })
          .returning()
      )[0]!;
      if (input.isDefault) {
        await this.markDefault(tx, principal.organizationId, created.id, input.role);
      }
      const stored = await this.findOne(tx, principal.organizationId, created.id);
      return serializePrinter(stored);
    });
  }

  async update(principal: AuthenticatedUser, printerId: string, input: UpdatePrinterRequest) {
    return this.database.db.transaction(async (tx) => {
      const current = await this.findOne(tx, principal.organizationId, printerId);
      const paper = input.paper ?? (current.paper as PrinterPaper);
      assertPaper(current.role as PrinterRole, paper);
      const active = input.active ?? current.active;
      await tx
        .update(printers)
        .set({
          name: input.name ?? current.name,
          paper,
          copies: input.copies ?? current.copies,
          active,
          isDefault: active ? current.isDefault : false,
          systemName:
            input.systemName === undefined ? current.systemName : cleanSystemName(input.systemName),
          networkHost:
            input.networkHost === undefined ? current.networkHost : cleanNetworkHost(input.networkHost),
          networkPort: input.networkPort ?? current.networkPort,
          updatedAt: new Date(),
        })
        .where(and(eq(printers.organizationId, principal.organizationId), eq(printers.id, printerId)));
      if (input.isDefault && active) {
        await this.markDefault(tx, principal.organizationId, printerId, current.role as PrinterRole);
      }
      if (input.isDefault === false) {
        await tx
          .update(printers)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(and(eq(printers.organizationId, principal.organizationId), eq(printers.id, printerId)));
      }
      return serializePrinter(await this.findOne(tx, principal.organizationId, printerId));
    });
  }

  async listDevices() {
    try {
      return { printers: await listHostPrinters(), notice: null };
    } catch (error) {
      const text = error instanceof Error ? error.message : '';
      const spoolerDown = /spooler|800706ba/i.test(text);
      return {
        printers: [],
        notice: spoolerDown
          ? 'O serviço de impressão do Windows está parado. USB e sem fio, se já estiverem instaladas, aparecem depois que o Spooler de Impressão estiver em execução.'
          : 'Não foi possível ler as impressoras instaladas neste computador.',
      };
    }
  }

  async spoolSale(principal: AuthenticatedUser, orderId: string, kind: 'RECEIPT' | 'INVOICE') {
    const document = await this.sale(principal, orderId, kind);
    const printer = (
      await this.database.db
        .select()
        .from(printers)
        .where(
          and(
            eq(printers.organizationId, principal.organizationId),
            eq(printers.role, kind === 'INVOICE' ? 'INVOICE' : 'RECEIPT'),
            eq(printers.active, true),
          ),
        )
        .orderBy(desc(printers.isDefault), printers.name)
        .limit(1)
    )[0];
    const text = renderPrintText(document);
    if (printer?.networkHost) {
      try {
        await printOnNetworkPrinter(printer.networkHost, printer.networkPort, text);
      } catch {
        throw new DomainError(
          'A impressora de rede não respondeu. Confira o IP e a porta 9100.',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/printer-unavailable',
          'PRINTER_UNAVAILABLE',
        );
      }
      return { printed: true, systemName: `${printer.networkHost}:${printer.networkPort}`, copies: document.copies };
    }
    if (!document.systemName) {
      throw new DomainError(
        'Nenhuma impressora vinculada para esta nota.',
        HttpStatus.CONFLICT,
        'https://kommex.local/problems/printer-not-linked',
        'PRINTER_NOT_LINKED',
      );
    }
    try {
      await printOnHostPrinter(document.systemName, text);
    } catch (error) {
      throw printerUnavailable(error);
    }
    return { printed: true, systemName: document.systemName, copies: document.copies };
  }

  async quote(principal: AuthenticatedUser, input: PrintQuoteRequest): Promise<PrintDocument> {
    const productIds = input.items.map((item) => item.productId);
    if (new Set(productIds).size !== productIds.length) {
      throw new DomainError('Each product may appear only once in an order');
    }
    return this.database.db.transaction(async (tx) => {
      const catalog = await tx
        .select({ id: products.id, name: products.name, sku: products.sku })
        .from(products)
        .where(and(eq(products.organizationId, principal.organizationId), eq(products.active, true)));
      const byId = new Map(catalog.map((product) => [product.id, product]));
      const lines = [];
      for (const item of input.items) {
        const product = byId.get(item.productId);
        if (!product) throw new DomainError('Product not found', HttpStatus.NOT_FOUND);
        const resolved = await resolveUnitPrice(tx, principal.organizationId, {
          productId: item.productId,
          customerId: input.customerId,
          quantity: item.quantity,
        });
        const canOverrideDiscount = can(principal, 'pricing.discount.override');
        const quoted = quoteSaleUnitPrice({
          catalogUnitPrice: resolved.unitPrice,
          requestedUnitPrice: item.unitPrice,
          itemPercent: item.discountPercent,
          orderPercent: input.discountPercent,
          maxDiscountPercent: resolved.maxDiscountPercent,
          minimumPrice: resolved.minimumPrice,
          canOverrideDiscount,
        });
        const priced = decideSaleUnitPrice({
          canOverrideDiscount,
          resolvedUnitPrice: resolved.unitPrice,
          requestedUnitPrice: quoted.unitPrice,
          minimumPrice: resolved.minimumPrice,
          maxDiscountPercent: resolved.maxDiscountPercent,
          productId: item.productId,
        });
        const quantity = new Decimal(item.quantity);
        const discountAmount = Decimal.max(priced.listUnitPrice.minus(priced.unitPrice), 0).mul(quantity);
        lines.push({
          name: product.name,
          sku: product.sku,
          quantity: quantity.toNumber(),
          unitPrice: priced.unitPrice.toNumber(),
          discountAmount: discountAmount.toNumber(),
          lineTotal: priced.unitPrice.mul(quantity).toNumber(),
        });
      }
      const customer = input.customerId
        ? await tx.query.customers.findFirst({
            columns: { name: true, document: true },
            where: and(
              eq(customers.organizationId, principal.organizationId),
              eq(customers.id, input.customerId),
            ),
          })
        : undefined;
      const profile = await this.profile(tx, principal.organizationId, 'QUOTE');
      const discountTotal = lines.reduce((sum, line) => sum + line.discountAmount, 0);
      const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
      return {
        ...profile,
        kind: 'QUOTE',
        title: 'Orçamento',
        customerName: customer?.name ?? null,
        customerDocument: customer?.document ?? null,
        number: null,
        issuedAt: new Date().toISOString(),
        items: lines,
        discountTotal,
        total,
        payments: [],
        changeAmount: 0,
        fiscalStatus: null,
        fiscalNumber: null,
        fiscalProtocol: null,
        note: 'Orçamento sem reserva de estoque e sem valor fiscal. O preço foi calculado pelo sistema.',
      };
    });
  }

  async sale(
    principal: AuthenticatedUser,
    orderId: string,
    kind: 'RECEIPT' | 'INVOICE',
  ): Promise<PrintDocument & { plainText: string }> {
    const order = await this.database.db.query.salesOrders.findFirst({
      where: and(eq(salesOrders.organizationId, principal.organizationId), eq(salesOrders.id, orderId)),
    });
    if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
    const [items, customer, payments, documents, operator] = await Promise.all([
      this.database.db
        .select({
          name: products.name,
          sku: products.sku,
          quantity: salesOrderItems.quantity,
          unitPrice: salesOrderItems.unitPrice,
          discountAmount: salesOrderItems.discountAmount,
          lineTotal: salesOrderItems.lineTotal,
        })
        .from(salesOrderItems)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, salesOrderItems.organizationId),
            eq(products.id, salesOrderItems.productId),
          ),
        )
        .where(
          and(
            eq(salesOrderItems.organizationId, principal.organizationId),
            eq(salesOrderItems.salesOrderId, orderId),
          ),
        ),
      order.customerId
        ? this.database.db.query.customers.findFirst({
            columns: { name: true, document: true },
            where: and(eq(customers.organizationId, principal.organizationId), eq(customers.id, order.customerId)),
          })
        : Promise.resolve(undefined),
      this.database.db
        .select({ method: salePayments.method, amount: salePayments.amount })
        .from(salePayments)
        .where(
          and(eq(salePayments.organizationId, principal.organizationId), eq(salePayments.salesOrderId, orderId)),
        ),
      this.database.db
        .select({
          status: fiscalDocuments.status,
          number: fiscalDocuments.number,
          series: fiscalDocuments.series,
          providerProtocol: fiscalDocuments.providerProtocol,
          kind: fiscalDocuments.kind,
        })
        .from(fiscalDocuments)
        .where(
          and(
            eq(fiscalDocuments.organizationId, principal.organizationId),
            eq(fiscalDocuments.salesOrderId, orderId),
          ),
        )
        .orderBy(desc(fiscalDocuments.createdAt)),
      order.createdBy
        ? this.database.db.query.users.findFirst({
            columns: { name: true },
            where: eq(users.id, order.createdBy),
          })
        : Promise.resolve(undefined),
    ]);
    const fiscal = documents.find((document) => document.status === 'AUTHORIZED') ?? documents[0] ?? null;
    const profile = await this.profile(this.database.db, principal.organizationId, kind);
    const lines = items.map((item) => ({
      name: item.name,
      sku: item.sku,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      discountAmount: Number(item.discountAmount),
      lineTotal: Number(item.lineTotal),
    }));
    const document: PrintDocument = {
      ...profile,
      kind,
      title:
        kind === 'INVOICE'
          ? 'Nota de saída'
          : fiscal?.status === 'AUTHORIZED' && fiscal.kind === 'NFCE'
            ? 'DANFE NFC-e'
            : 'Cupom sem valor fiscal',
      customerName: customer?.name ?? null,
      customerDocument: customer?.document ?? null,
      number: order.number,
      issuedAt: (order.confirmedAt ?? order.createdAt).toISOString(),
      items: lines,
      discountTotal: lines.reduce((sum, line) => sum + line.discountAmount, 0),
      surchargeTotal: Number(order.freightAmount),
      operatorName: operator?.name ?? null,
      total: Number(order.total),
      payments: payments.map((payment) => ({ method: payment.method, amount: Number(payment.amount) })),
      changeAmount: Number(order.changeAmount),
      fiscalStatus: fiscal?.status ?? order.fiscalStatus,
      fiscalNumber: fiscal?.number == null ? null : `${fiscal.series}/${fiscal.number}`,
      fiscalProtocol: fiscal?.providerProtocol ?? null,
      note:
        kind === 'INVOICE'
          ? 'Impressão interna da venda. Não é o XML nem o DANFE da SEFAZ.'
          : 'Obrigado, volte sempre!',
    };
    return { ...document, plainText: renderPrintText(document) };
  }

  async paymentSlip(principal: AuthenticatedUser, orderId: string) {
    const document = await this.sale(principal, orderId, 'RECEIPT');
    const pdf = await renderPaymentSlip(document);
    const number = document.number ?? orderId.slice(0, 8);
    return {
      fileName: `nota-pagamento-${number}.pdf`,
      contentBase64: pdf.toString('base64'),
    };
  }

  private async profile(
    db: DatabaseService['db'] | Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    organizationId: string,
    role: PrinterRole,
  ) {
    const [organization, printer] = await Promise.all([
      db.query.organizations.findFirst({
        where: eq(organizations.id, organizationId),
      }),
      db
        .select()
        .from(printers)
        .where(and(eq(printers.organizationId, organizationId), eq(printers.role, role), eq(printers.active, true)))
        .orderBy(desc(printers.isDefault), printers.name)
        .limit(1),
    ]);
    if (!organization) throw new DomainError('Organization not found', HttpStatus.NOT_FOUND);
    const chosen = printer[0];
    const address = [
      organization.street,
      organization.number,
      organization.district,
      organization.city,
      organization.state,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      paper: (chosen?.paper ?? (role === 'INVOICE' ? 'A4' : 'THERMAL_80')) as PrinterPaper,
      copies: chosen?.copies ?? 1,
      printerName: chosen?.name ?? null,
      systemName: chosen?.networkHost
        ? `${chosen.networkHost}:${chosen.networkPort}`
        : (chosen?.systemName ?? null),
      issuerName: organization.name,
      issuerDocument: organization.document,
      issuerAddress: address || null,
    };
  }

  private async findOne(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    organizationId: string,
    printerId: string,
  ) {
    const row = await tx.query.printers.findFirst({
      where: and(eq(printers.organizationId, organizationId), eq(printers.id, printerId)),
    });
    if (!row) throw new DomainError('Printer not found', HttpStatus.NOT_FOUND);
    return row;
  }

  private async markDefault(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    organizationId: string,
    printerId: string,
    role: PrinterRole,
  ) {
    await tx
      .update(printers)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(
        and(eq(printers.organizationId, organizationId), eq(printers.role, role), ne(printers.id, printerId)),
      );
    await tx
      .update(printers)
      .set({ isDefault: true, active: true, updatedAt: new Date() })
      .where(and(eq(printers.organizationId, organizationId), eq(printers.id, printerId)));
  }
}

function serializePrinter(row: typeof printers.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    paper: row.paper,
    copies: row.copies,
    active: row.active,
    isDefault: row.isDefault,
    systemName: row.systemName,
    networkHost: row.networkHost,
    networkPort: row.networkPort,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function printerUnavailable(error: unknown): DomainError {
  const text = error instanceof Error ? error.message : '';
  const spoolerDown = /spooler|800706ba/i.test(text);
  return new DomainError(
    spoolerDown
      ? 'O Windows não respondeu ao serviço de impressão. Inicie o Spooler de Impressão e procure de novo.'
      : 'Não foi possível falar com a impressora deste computador.',
    HttpStatus.CONFLICT,
    'https://kommex.local/problems/printer-unavailable',
    'PRINTER_UNAVAILABLE',
  );
}

function cleanNetworkHost(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null;
  try {
    return assertNetworkHost(value);
  } catch {
    throw new DomainError('Endereço de rede da impressora inválido', HttpStatus.BAD_REQUEST);
  }
}

function cleanSystemName(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null;
  try {
    return assertSystemPrinterName(value);
  } catch {
    throw new DomainError('Nome da impressora do Windows inválido', HttpStatus.BAD_REQUEST);
  }
}

function assertPaper(role: PrinterRole, paper: PrinterPaper) {
  const thermal = paper === 'THERMAL_58' || paper === 'THERMAL_80';
  if ((role === 'RECEIPT' || role === 'QUOTE') && !thermal) {
    throw new DomainError('Receipt and quote printers use thermal paper', HttpStatus.CONFLICT);
  }
  if (role === 'INVOICE' && paper !== 'A4') {
    throw new DomainError('Invoice printers use A4 paper', HttpStatus.CONFLICT);
  }
}
