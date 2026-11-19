'use client';

import { IconArrowLeft, IconBarcode, IconMapPin } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { bipe } from '@/lib/bipe';
import { formatCalendarDate } from '@/lib/format';
import { loadPurchaseOrders } from '@/lib/screen-data';
import type { PurchaseOrderItemView, PurchaseOrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

type Sugestao = {
  code: string | null;
  name: string | null;
  reason: string;
};

function mesmoCodigo(item: PurchaseOrderItemView, code: string): boolean {
  const alvo = code.trim().toLowerCase();
  if (!alvo) return false;
  return (
    item.productSku?.toLowerCase() === alvo ||
    (item.barcode != null && item.barcode.toLowerCase() === alvo)
  );
}

function mensagem(error: unknown): string {
  if (error instanceof ApiError) return error.message || 'Não foi possível registrar a entrada.';
  return describeFailure(error, 'Não foi possível registrar a entrada.');
}

export default function WmsRecebimentoPage(): React.ReactNode {
  const receber = usePermission('purchases.status');
  const loader = useCallback(() => loadPurchaseOrders(), []);
  const { data, error, loading, reload } = useResource(loader, {
    key: 'screen:wms-recebimento',
    tags: ['purchases'],
  });
  const aprovados = useMemo(
    () => (data ?? []).filter((order) => order.status === 'APPROVED'),
    [data],
  );
  const [pedidoId, setPedidoId] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<'produto' | 'prateleira'>('produto');
  const [linha, setLinha] = useState<PurchaseOrderItemView | null>(null);
  const [sugestao, setSugestao] = useState<Sugestao | null>(null);
  const [enderecos, setEnderecos] = useState<Record<string, string>>({});
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

  const pedido = aprovados.find((order) => order.id === pedidoId) ?? null;
  const faltam = pedido?.items.filter((item) => !enderecos[item.productId]) ?? [];

  useEffect(() => {
    if (!pedido || ocupado) return;
    const timer = window.setInterval(() => {
      if (document.querySelector('dialog[open]')) return;
      const ativo = document.activeElement;
      if (
        ativo instanceof HTMLElement &&
        (ativo.tagName === 'INPUT' || ativo.tagName === 'TEXTAREA' || ativo.tagName === 'SELECT')
      ) {
        return;
      }
      campo.current?.focus();
    }, 700);
    campo.current?.focus();
    return () => window.clearInterval(timer);
  }, [ocupado, pedido]);

  function escolher(order: PurchaseOrderView) {
    setPedidoId(order.id);
    setEtapa('produto');
    setLinha(null);
    setSugestao(null);
    setEnderecos({});
    setCodigo('');
    setErro(null);
    setAviso(null);
  }

  async function biparProduto(valor: string) {
    if (!pedido) return;
    const item = pedido.items.find((candidato) => mesmoCodigo(candidato, valor));
    if (!item) {
      bipe(false);
      setErro('Produto não está neste pedido.');
      setCodigo('');
      return;
    }
    if (enderecos[item.productId]) {
      bipe(false);
      setErro('Este item já tem prateleira. Bipe o próximo produto.');
      setCodigo('');
      return;
    }
    setErro(null);
    setAviso(null);
    setLinha(item);
    setOcupado(true);
    try {
      const resposta = (await apiFetch(
        `inventory/locations/suggest?warehouseId=${encodeURIComponent(pedido.warehouseId)}&productId=${encodeURIComponent(item.productId)}&quantity=${encodeURIComponent(String(item.quantity))}`,
      )) as {
        location?: { code?: string | null; name?: string | null } | null;
        reason?: string;
      };
      setSugestao({
        code: resposta.location?.code ?? null,
        name: resposta.location?.name ?? null,
        reason: resposta.reason ?? 'Bipe a etiqueta da prateleira.',
      });
    } catch (caught) {
      setSugestao({
        code: null,
        name: null,
        reason: mensagem(caught),
      });
    } finally {
      setOcupado(false);
      setEtapa('prateleira');
      setCodigo('');
      campo.current?.focus();
    }
  }

  function biparPrateleira(valor: string) {
    if (!linha) return;
    if (mesmoCodigo(linha, valor)) {
      bipe(false);
      setErro('Bipe a etiqueta da prateleira, não o produto.');
      setCodigo('');
      return;
    }
    bipe(true);
    setEnderecos((atual) => ({ ...atual, [linha.productId]: valor.trim() }));
    setLinha(null);
    setSugestao(null);
    setEtapa('produto');
    setErro(null);
    setCodigo('');
    campo.current?.focus();
  }

  async function confirmar() {
    if (!pedido || faltam.length > 0) return;
    setOcupado(true);
    setErro(null);
    try {
      await apiFetch(`purchases/orders/${encodeURIComponent(pedido.id)}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          placements: pedido.items.map((item) => ({
            productId: item.productId,
            locationCode: enderecos[item.productId],
          })),
        }),
      });
      bipe(true);
      setAviso(`Entrada do pedido ${pedido.number} registrada nas prateleiras bipadas.`);
      setPedidoId(null);
      setEnderecos({});
      await reload();
    } catch (caught) {
      bipe(false);
      setErro(mensagem(caught));
    } finally {
      setOcupado(false);
    }
  }

  function aoBipar(valor?: string) {
    const lido = (valor ?? codigo).trim();
    if (!lido || ocupado) return;
    if (etapa === 'prateleira') biparPrateleira(lido);
    else void biparProduto(lido);
  }

  if (loading) return <LoadingState label="Carregando pedidos aprovados..." />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <PageHeader
        title="Recebimento"
        description="Bipe o produto, depois a etiqueta da prateleira. A entrada só grava quando todos os itens tiverem endereço."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/wms">
              <IconArrowLeft className="size-4" />
              WMS
            </Link>
          </Button>
        }
      />
      {aviso ? <InlineAlert tone="success">{aviso}</InlineAlert> : null}
      {erro ? <InlineAlert tone="danger">{erro}</InlineAlert> : null}
      {!receber.allowed ? (
        <InlineAlert>Seu usuário não pode dar entrada em compra.</InlineAlert>
      ) : null}

      {!pedido ? (
        <div className="space-y-3">
          {aprovados.length === 0 ? (
            <Card className="p-5 text-sm text-muted">
              Nenhum pedido de compra aprovado aguardando entrada.
            </Card>
          ) : (
            aprovados.map((order) => (
              <button
                key={order.id}
                type="button"
                className="flex min-h-20 w-full flex-col items-start justify-center rounded-2xl border border-border bg-surface px-5 py-4 text-left"
                onClick={() => escolher(order)}
              >
                <span className="text-lg font-semibold">{order.number}</span>
                <span className="text-sm text-muted">
                  {order.supplierName ?? 'Fornecedor'} · {order.warehouseName ?? 'Depósito'} ·{' '}
                  {order.items.length} {order.items.length === 1 ? 'item' : 'itens'}
                </span>
              </button>
            ))
          )}
        </div>
      ) : (
        <Card className="space-y-4 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-muted">{pedido.supplierName}</p>
              <p className="text-xl font-semibold">{pedido.number}</p>
            </div>
            <Button variant="ghost" onClick={() => setPedidoId(null)}>
              Trocar
            </Button>
          </div>

          {etapa === 'prateleira' && linha ? (
            <div className="rounded-2xl border border-border bg-surface-subtle p-4">
              <p className="text-sm text-muted">Guardar</p>
              <p className="text-2xl font-semibold leading-tight">{linha.productName}</p>
              <p className="mt-1 text-lg tabular-nums">
                {linha.quantity} un
                {linha.lotCode ? ` · lote ${linha.lotCode}` : ''}
                {linha.expiresOn ? ` · val. ${formatCalendarDate(linha.expiresOn)}` : ''}
              </p>
              <p className="mt-4 flex items-center gap-2 text-sm text-muted">
                <IconMapPin className="size-4" />
                Sugestão
              </p>
              <p className="text-4xl font-semibold tracking-tight">
                {sugestao?.code ?? 'Sem endereço'}
              </p>
              <p className="mt-1 text-sm text-muted">{sugestao?.reason}</p>
            </div>
          ) : (
            <p className="text-lg font-medium">
              {faltam.length === 0
                ? 'Todos os itens têm prateleira.'
                : `Bipe o produto. Faltam ${faltam.length}.`}
            </p>
          )}

          <label className="block text-sm font-medium" htmlFor="leitor-recebimento">
            {etapa === 'prateleira' ? 'Etiqueta da prateleira' : 'Código do produto'}
          </label>
          <input
            id="leitor-recebimento"
            ref={campo}
            value={codigo}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={ocupado || !receber.allowed}
            placeholder={etapa === 'prateleira' ? 'Bipe a prateleira' : 'Bipe o produto'}
            className="min-h-16 w-full rounded-2xl border border-border bg-surface px-4 text-2xl font-semibold tracking-wide text-foreground outline-none focus:border-primary"
            onChange={(event) => setCodigo(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                aoBipar();
              }
            }}
          />
          <CodeCapture onCode={(lido) => aoBipar(lido)} label="Ler com a câmera" />

          <ul className="space-y-2">
            {pedido.items.map((item) => (
              <li
                key={item.productId}
                className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-3"
              >
                <span>
                  <span className="block font-medium">{item.productName}</span>
                  <span className="text-sm text-muted">{item.productSku}</span>
                </span>
                <span className="text-right text-sm font-semibold">
                  {enderecos[item.productId] ?? `${item.quantity} un`}
                </span>
              </li>
            ))}
          </ul>

          <Button
            className="min-h-16 w-full text-lg"
            disabled={ocupado || faltam.length > 0 || !receber.allowed}
            onClick={() => void confirmar()}
          >
            <IconBarcode className="size-5" />
            Confirmar armazenagem
          </Button>
        </Card>
      )}
    </div>
  );
}
