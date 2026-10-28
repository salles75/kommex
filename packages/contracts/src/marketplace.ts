import { z } from 'zod';

import { uuidSchema } from './common';

export const marketplaceChannelSchema = z.enum(['MERCADO_LIVRE', 'SHOPEE', 'AMAZON']);
export type MarketplaceChannel = z.infer<typeof marketplaceChannelSchema>;

export const marketplaceListingStatusSchema = z.enum(['ACTIVE', 'PAUSED']);
export type MarketplaceListingStatus = z.infer<typeof marketplaceListingStatusSchema>;

export const startMarketplaceConnectRequestSchema = z
  .object({
    channel: marketplaceChannelSchema,
  })
  .strict();
export type StartMarketplaceConnectRequest = z.infer<typeof startMarketplaceConnectRequestSchema>;

export const connectMarketplaceRequestSchema = z
  .object({
    code: z.string().trim().min(1).max(2048),
    state: z.string().trim().min(1).max(4096),
    shopId: z
      .string()
      .trim()
      .regex(/^\d+$/)
      .optional(),
    sellerId: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type ConnectMarketplaceRequest = z.infer<typeof connectMarketplaceRequestSchema>;

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).max(max).optional(),
  );

const httpsUrlSchema = z
  .string()
  .trim()
  .url()
  .max(2000)
  .refine((value) => value.startsWith('https://'), 'A imagem precisa ser um endereço https.');

const listingImageSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    if (/^media:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return true;
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Adicione a foto pelo arquivo ou informe um link https.');

export const uploadListingImageRequestSchema = z
  .object({
    content: z.string().trim().min(32).max(2_700_000),
  })
  .strict();
export type UploadListingImageRequest = z.infer<typeof uploadListingImageRequestSchema>;

export const checkListingImageRequestSchema = z
  .object({
    url: httpsUrlSchema,
  })
  .strict();
export type CheckListingImageRequest = z.infer<typeof checkListingImageRequestSchema>;

export const marketplaceRedirectSchema = z
  .string()
  .trim()
  .url()
  .max(300)
  .refine((value) => {
    try {
      return new URL(value).pathname === '/marketplace/callback';
    } catch {
      return false;
    }
  }, 'O endereço de retorno precisa ser a página /marketplace/callback.');

export const listingAttributeSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    value: z.string().trim().max(500),
  })
  .strict();
export type ListingAttribute = z.infer<typeof listingAttributeSchema>;

export const listingConditionSchema = z.enum(['NEW', 'USED']);
export const listingTypeSchema = z.enum(['gold_special', 'gold_pro', 'free']);
export const warrantyTypeSchema = z.enum(['NONE', 'SELLER', 'FACTORY']);

const listingFields = {
  categoryId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(20).max(200),
  description: z.string().trim().min(20).max(5000),
  price: z.number().finite().positive().max(999_999_999),
  condition: listingConditionSchema,
  brand: optionalText(120),
  gtin: optionalText(20),
  imageUrls: z.array(listingImageSchema).min(1).max(9),
  weightKg: z.number().finite().positive().max(999).optional(),
  packageLengthCm: z.number().finite().positive().max(999).optional(),
  packageWidthCm: z.number().finite().positive().max(999).optional(),
  packageHeightCm: z.number().finite().positive().max(999).optional(),
  listingType: listingTypeSchema.optional(),
  warrantyType: warrantyTypeSchema.optional(),
  warrantyDays: z.number().int().min(0).max(3650).optional(),
  logisticId: z.number().int().positive().optional(),
  attributes: z.array(listingAttributeSchema).max(40).optional(),
};

export const publishListingRequestSchema = z
  .object({
    productId: uuidSchema,
    channel: marketplaceChannelSchema,
    ...listingFields,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.channel === 'MERCADO_LIVRE' && value.title.length > 60) {
      context.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'O título do Mercado Livre tem no máximo 60 caracteres.',
      });
    }
    if (value.channel === 'SHOPEE' && value.title.length > 120) {
      context.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'O título da Shopee tem no máximo 120 caracteres.',
      });
    }
    if (value.channel === 'AMAZON') {
      if (!value.brand?.trim()) {
        context.addIssue({ code: 'custom', path: ['brand'], message: 'A Amazon exige a marca.' });
      }
      if (!value.gtin || !/^\d{8,14}$/.test(value.gtin)) {
        context.addIssue({
          code: 'custom',
          path: ['gtin'],
          message: 'A Amazon exige o EAN, com 8 a 14 dígitos.',
        });
      }
      if (!/^[A-Za-z0-9_]{2,80}$/.test(value.categoryId)) {
        context.addIssue({
          code: 'custom',
          path: ['categoryId'],
          message: 'O tipo de produto da Amazon usa letras, números e sublinhado. Exemplo: LUGGAGE.',
        });
      }
    }
    if (value.channel === 'SHOPEE') {
      if (!/^\d+$/.test(value.categoryId)) {
        context.addIssue({
          code: 'custom',
          path: ['categoryId'],
          message: 'A categoria da Shopee é o número da categoria.',
        });
      }
      if (value.weightKg == null) {
        context.addIssue({
          code: 'custom',
          path: ['weightKg'],
          message: 'A Shopee exige o peso bruto em quilos.',
        });
      }
      if (value.packageLengthCm == null || value.packageWidthCm == null || value.packageHeightCm == null) {
        context.addIssue({
          code: 'custom',
          path: ['packageLengthCm'],
          message: 'A Shopee exige comprimento, largura e altura da embalagem, em centímetros.',
        });
      }
    }
  });
export type PublishListingRequest = z.infer<typeof publishListingRequestSchema>;

export const updateListingRequestSchema = z.object(listingFields).strict();
export type UpdateListingRequest = z.infer<typeof updateListingRequestSchema>;

export const saveMarketplaceAppRequestSchema = z
  .object({
    channel: marketplaceChannelSchema,
    clientId: z.string().trim().min(1).max(200),
    clientSecret: z.string().trim().min(1).max(500).optional(),
    redirectUri: marketplaceRedirectSchema,
    apiHost: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.channel === 'SHOPEE' && !/^\d+$/.test(value.clientId)) {
      context.addIssue({
        code: 'custom',
        path: ['clientId'],
        message: 'O Partner ID da Shopee é numérico.',
      });
    }
    if (value.channel === 'SHOPEE' && value.apiHost && !/^https:\/\/[^ ]+$/.test(value.apiHost)) {
      context.addIssue({
        code: 'custom',
        path: ['apiHost'],
        message: 'O endereço da Shopee precisa começar com https://.',
      });
    }
    if (value.channel === 'AMAZON' && !value.apiHost) {
      context.addIssue({
        code: 'custom',
        path: ['apiHost'],
        message: 'A Amazon exige o ID do aplicativo, no formato amzn1.sp.solution.',
      });
    }
  });
export type SaveMarketplaceAppRequest = z.infer<typeof saveMarketplaceAppRequestSchema>;

export const marketplaceAttributeQuerySchema = z
  .object({
    channel: marketplaceChannelSchema,
    categoryId: z.string().trim().min(1).max(40),
  })
  .strict();
export type MarketplaceAttributeQuery = z.infer<typeof marketplaceAttributeQuerySchema>;

export const marketplaceFeeQuerySchema = z
  .object({
    channel: marketplaceChannelSchema,
    price: z.string().trim().regex(/^\d+([.,]\d{1,4})?$/),
    categoryId: z.string().trim().max(40).optional(),
    listingType: z.enum(['gold_special', 'gold_pro', 'free']).optional(),
    shippingMode: z.enum(['me2', 'me1', 'custom', 'not_specified']).optional(),
    logisticType: z
      .enum(['drop_off', 'cross_docking', 'xd_drop_off', 'self_service', 'fulfillment', 'default', 'not_specified'])
      .optional(),
    productId: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      uuidSchema.optional(),
    ),
  })
  .strict();
export type MarketplaceFeeQuery = z.infer<typeof marketplaceFeeQuerySchema>;

export const marketplacePerformanceQuerySchema = z
  .object({
    days: z.coerce
      .number()
      .int()
      .refine((value) => value === 1 || value === 7 || value === 14 || value === 30),
  })
  .strict();
export type MarketplacePerformanceQuery = z.infer<typeof marketplacePerformanceQuerySchema>;

export const marketplacePricingPreviewSchema = z
  .object({
    channel: marketplaceChannelSchema,
    price: z.string().trim().regex(/^\d+([.,]\d{1,4})?$/),
    cost: z.string().trim().regex(/^\d+([.,]\d{1,4})?$/),
    taxPercent: z
      .string()
      .trim()
      .regex(/^\d+([.,]\d{1,2})?$/)
      .optional(),
    listingType: z.enum(['gold_special', 'gold_pro', 'free']).optional(),
  })
  .strict();
export type MarketplacePricingPreviewRequest = z.infer<typeof marketplacePricingPreviewSchema>;

export interface MarketplaceFeeQuote {
  channel: MarketplaceChannel;
  price: string;
  percent: string | null;
  percentMax: string | null;
  percentAmount: string | null;
  percentAmountMax: string | null;
  fixedAmount: string | null;
  feeAmount: string | null;
  feeAmountMax: string | null;
  receives: string | null;
  receivesMax: string | null;
  shippingSubsidy: string | null;
  cost: string | null;
  profit: string | null;
  belowCost: boolean;
  source: string;
  notice: string | null;
}

export interface MarketplaceAccountView {
  id: string;
  channel: MarketplaceChannel;
  sellerName: string | null;
  externalSellerId: string;
  active: boolean;
  expiresAt: string;
}

export interface MarketplaceChannelView {
  channel: MarketplaceChannel;
  configured: boolean;
  account: MarketplaceAccountView | null;
}

export interface MarketplaceAppView {
  channel: MarketplaceChannel;
  clientId: string | null;
  secretSet: boolean;
  redirectUri: string | null;
  apiHost: string | null;
}

export interface MarketplaceAttributeField {
  id: string;
  name: string;
  required: boolean;
  hint: string | null;
  valueType: 'text' | 'number' | 'list';
  options: Array<{ id: string; name: string }>;
}

export interface MarketplaceAttributeResult {
  fields: MarketplaceAttributeField[];
  notice: string | null;
}

export interface MarketplaceLogisticOption {
  id: number;
  name: string;
}

export interface MarketplaceListingView {
  id: string;
  channel: MarketplaceChannel;
  externalId: string;
  status: MarketplaceListingStatus;
  categoryId: string;
  title: string;
  description: string;
  price: string;
  condition: 'NEW' | 'USED';
  listingType: 'gold_special' | 'gold_pro' | 'free' | null;
  brand: string | null;
  gtin: string | null;
  imageUrls: string[];
  weightKg: string | null;
  packageLengthCm: string | null;
  packageWidthCm: string | null;
  packageHeightCm: string | null;
  warrantyType: 'NONE' | 'SELLER' | 'FACTORY' | null;
  warrantyDays: number | null;
  logisticId: number | null;
  attributes: ListingAttribute[];
  lastError: string | null;
  syncedAt: string | null;
}

export interface MarketplaceProductView {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  price: string;
  grossWeight: string | null;
  brand: string | null;
  barcode: string | null;
  dimensionsLength: string | null;
  dimensionsWidth: string | null;
  dimensionsHeight: string | null;
  availableQuantity: number;
  listings: MarketplaceListingView[];
}

export interface MarketplaceOverview {
  channels: MarketplaceChannelView[];
  products: MarketplaceProductView[];
}

const optionalDecimalQuery = z.preprocess(
  (value) => (value === '' || value == null ? undefined : value),
  z
    .string()
    .trim()
    .regex(/^\d+([.,]\d{1,4})?$/)
    .optional(),
);

export const marketIntelligenceQuerySchema = z
  .object({
    q: z.string().trim().max(80).optional().default(''),
    cost: optionalDecimalQuery,
    price: optionalDecimalQuery,
    listingType: z.enum(['gold_special', 'gold_pro']).optional().default('gold_special'),
    productId: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      uuidSchema.optional(),
    ),
    link: z.preprocess((value) => {
      if (typeof value !== 'string') return undefined;
      const trimmed = value.trim();
      if (!trimmed) return undefined;
      return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    }, z.string().url().max(8000).optional()),
  })
  .strict();
export type MarketIntelligenceQuery = z.infer<typeof marketIntelligenceQuerySchema>;

export interface MarketListingReference {
  url: string;
  site: string;
  title: string;
  price: string | null;
  note: string | null;
  yourPrice: string | null;
  difference: string | null;
  compared: 'below' | 'above' | 'equal' | null;
}

export interface MarketCategorySlice {
  id: string;
  name: string;
  listingCount: number;
  sharePercent: string;
}

export interface MarketListingInsight {
  id: string;
  title: string;
  permalink: string;
  thumbnail: string | null;
  price: string;
  soldQuantity: number | null;
  sellerName: string;
  freeShipping: boolean;
  condition: 'NEW' | 'USED' | 'UNKNOWN';
  feeAmount: string;
  receives: string;
  profit: string | null;
  marginPercent: string | null;
}

export interface MarketCompetitorInsight {
  sellerName: string;
  listings: number;
  soldObserved: number | null;
  priceMin: string;
  priceMax: string;
}

export interface MarketOpportunity {
  title: string;
  reason: string;
  score: number;
  listingId: string | null;
  permalink: string | null;
}

export interface MarketProfitSide {
  listingType: 'gold_special' | 'gold_pro';
  label: string;
  price: string;
  feePercent: string | null;
  feeAmount: string;
  receives: string;
  cost: string | null;
  profit: string | null;
  marginPercent: string | null;
  belowCost: boolean;
}

export interface MarketIntelligenceReport {
  query: string;
  connected: boolean;
  limitation: string | null;
  source: string;
  discovery: {
    domainName: string;
    categoryId: string;
    categoryName: string;
    path: string[];
    listingCount: number;
  } | null;
  suggestions: string[];
  siblings: MarketCategorySlice[];
  reference: MarketListingReference | null;
  summary: {
    sampleSize: number;
    totalResults: number | null;
    sellers: number | null;
    soldObserved: number | null;
    soldPublished: boolean;
    priceMin: string | null;
    priceAverage: string | null;
    priceAverageBasis: 'published_sales' | 'asking' | null;
    priceMedian: string | null;
    priceMax: string | null;
    freeShippingShare: string | null;
  };
  bestSellers: MarketListingInsight[];
  competitors: MarketCompetitorInsight[];
  opportunities: MarketOpportunity[];
  profitability: {
    position: string | null;
    notice: string;
    classic: MarketProfitSide | null;
    premium: MarketProfitSide | null;
  };
  listings: MarketListingInsight[];
}

export interface MarketplaceQuietListing {
  id: string;
  channel: MarketplaceChannel;
  title: string;
  sku: string;
}

export interface MarketplacePerformance {
  days: number;
  listingsActive: number;
  productsListed: number;
  orders: number;
  units: string;
  revenue: string;
  previousRevenue: string;
  revenueChangePercent: string | null;
  cost: string | null;
  costMissingLines: number;
  estimatedFees: string | null;
  feesComplete: boolean;
  contribution: string | null;
  averageTicket: string | null;
  quietListings: MarketplaceQuietListing[];
  notice: string;
}

export interface MarketplacePricingPreview {
  channel: MarketplaceChannel;
  price: string;
  cost: string;
  taxPercent: string;
  taxAmount: string;
  feeAmount: string | null;
  profit: string;
  marginPercent: string;
  beforeFee: boolean;
  notice: string;
}
