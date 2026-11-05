import { splitScan } from '@/lib/product-code';
import { searchProducts } from '@/lib/product-search';
import type { ProductView } from '@/lib/types';

const DB_NAME = 'kommex-catalog';

export interface ProdutoLocal {
  id: string;
  codigoBarras: string;
  nome: string;
  preco: number;
  product: ProductView;
}

export interface VendaPendente {
  id: string;
  idempotencyKey: string;
  body: Record<string, unknown>;
  createdAt: string;
}

const byCode = new Map<string, ProductView>();
let catalog: readonly ProductView[] = [];
let version = 0;
const listeners = new Set<() => void>();

export function subscribeProdutos(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function produtosVersion(): number {
  return version;
}

export function indexProdutos(products: readonly ProductView[]): void {
  catalog = products;
  byCode.clear();
  for (const product of products) {
    if (product.barcode) byCode.set(product.barcode, product);
    if (product.sku) byCode.set(product.sku, product);
    if (product.code) byCode.set(product.code, product);
  }
  version += 1;
  for (const listener of listeners) listener();
}

export interface ConsultaLocal {
  texto: string;
  quantidade: string | null;
  resultados: readonly ProductView[];
  produtoUnico: ProductView | null;
}

function sameCode(left: string | null | undefined, right: string): boolean {
  if (!left) return false;
  return left.trim().toLocaleLowerCase('pt-BR') === right.trim().toLocaleLowerCase('pt-BR');
}

function codigoPronto(texto: string): boolean {
  if (!texto || /\s/.test(texto)) return false;
  if (/^\d+$/.test(texto)) return texto.length >= 8 && texto.length <= 14;
  return texto.length >= 4;
}

export function lerConsultaLocal(raw: string): ConsultaLocal {
  const products = listProdutos();
  const scan = splitScan(raw, products);
  const texto = (scan ? scan.code : raw).trim();
  const quantidade = scan ? scan.quantity : null;
  if (!texto) return { texto, quantidade, resultados: [], produtoUnico: null };
  const exatos = products.filter(
    (product) => sameCode(product.barcode, texto) || sameCode(product.sku, texto) || sameCode(product.code, texto),
  );
  const produtoUnico = codigoPronto(texto) && exatos.length === 1 ? (exatos[0] ?? null) : null;
  const resultados = exatos.length > 0 ? exatos.slice(0, 8) : searchProducts(products, texto, 8);
  return { texto, quantidade, resultados, produtoUnico };
}

export function findProduto(code: string): ProductView | undefined {
  const value = code.trim();
  if (!value) return undefined;
  return byCode.get(value);
}

export function listProdutos(): readonly ProductView[] {
  return catalog;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('produtos')) {
        const produtos = db.createObjectStore('produtos', { keyPath: 'id' });
        produtos.createIndex('codigoBarras', 'codigoBarras');
        produtos.createIndex('nome', 'nome');
        produtos.createIndex('preco', 'preco');
      }
      if (!db.objectStoreNames.contains('vendasPendentes')) {
        db.createObjectStore('vendasPendentes', { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function toRow(product: ProductView): ProdutoLocal {
  return {
    id: product.id,
    codigoBarras: product.barcode ?? product.sku ?? product.code ?? '',
    nome: product.name,
    preco: product.price ?? 0,
    product,
  };
}

export async function bulkPutProdutos(products: readonly ProductView[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('produtos', 'readwrite');
    const store = tx.objectStore('produtos');
    store.clear();
    for (const product of products) store.put(toRow(product));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  indexProdutos(products);
}

export async function hydrateProdutos(): Promise<ProductView[]> {
  const db = await openDb();
  const rows = await new Promise<ProdutoLocal[]>((resolve, reject) => {
    const tx = db.transaction('produtos', 'readonly');
    const request = tx.objectStore('produtos').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const products = rows.map((row) => row.product);
  indexProdutos(products);
  return products;
}

export async function putVendaPendente(sale: VendaPendente): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('vendasPendentes', 'readwrite');
    const request = tx.objectStore('vendasPendentes').put(sale);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function removeVendaPendente(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('vendasPendentes', 'readwrite');
    const request = tx.objectStore('vendasPendentes').delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function listVendasPendentes(): Promise<VendaPendente[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('vendasPendentes', 'readonly');
    const request = tx.objectStore('vendasPendentes').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
