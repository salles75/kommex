'use client';

import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { FieldHelp, Input } from '@/components/ui/fields';
import { apiFetch } from '@/lib/api';
import { isListingImage, listingImageSrc, prepareListingPhoto } from '@/lib/listing-photo';
import { describeFailure } from '@/lib/failure';

export function ListingPreview({ src, className }: { src: string; className: string }): React.ReactNode {
  return (
    // Foto de anúncio: URL externa arbitrária ou proxy autenticado, fora do otimizador do Next.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={className} />
  );
}

export function ListingPhotos({
  images,
  onChange,
}: {
  images: string[];
  onChange: (images: string[]) => void;
}): React.ReactNode {
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photos = images.filter(isListingImage);
  const cover = photos[0];

  async function addFile(file: File | undefined) {
    if (!file || photos.length >= 9) return;
    setBusy(true);
    setError(null);
    try {
      const content = await prepareListingPhoto(file);
      const saved = await apiFetch<{ id: string }>(
        'marketplace/media',
        { method: 'POST', body: JSON.stringify({ content }) },
        { skipInvalidate: true },
      );
      onChange([...photos, `media:${saved.id}`]);
    } catch (cause) {
      setError(describeFailure(cause, 'Não foi possível guardar a foto.'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function addLink() {
    const url = link.trim();
    if (!url || photos.length >= 9) return;
    if (!isListingImage(url) || url.startsWith('media:')) {
      setError('O link precisa começar com https:// e abrir a foto direto.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const checked = await apiFetch<{ url: string }>(
        'marketplace/media/link',
        { method: 'POST', body: JSON.stringify({ url }) },
        { skipInvalidate: true },
      );
      onChange([...photos, checked.url]);
      setLink('');
    } catch (cause) {
      setError(describeFailure(cause, 'Não foi possível usar esse link.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 sm:col-span-2">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        Fotos
        <FieldHelp label="Fotos">
          A primeira foto é a capa: o comprador vê ela na busca, recortada em quadrado. As outras aparecem dentro do anúncio. O jeito principal é clicar em Adicionar foto. Se a foto for muito grande, o sistema diminui até caber. Também dá para colar um link, se ele começar com https:// e abrir a imagem direto. Foto com fundo transparente fica com fundo branco, para não aparecer preta.
        </FieldHelp>
      </p>
      <p className="text-xs text-muted">Até 9 fotos. A primeira é a capa que o comprador vê na busca.</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="Arquivo da foto"
          onChange={(event) => void addFile(event.target.files?.[0])}
        />
        <Button type="button" disabled={busy || photos.length >= 9} onClick={() => fileRef.current?.click()}>
          {busy ? 'Enviando a foto...' : 'Adicionar foto'}
        </Button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Link da foto"
          value={link}
          placeholder="Ou cole um link https://"
          onChange={(event) => setLink(event.target.value)}
        />
        <Button type="button" variant="secondary" disabled={busy || photos.length >= 9 || !link.trim()} onClick={() => void addLink()}>
          Usar link
        </Button>
      </div>
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      {cover ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <figure>
            <ListingPreview src={listingImageSrc(cover)} className="aspect-square w-full max-w-40 rounded-xl border border-border object-cover" />
            <figcaption className="mt-1.5 text-xs text-muted">Na busca, a capa aparece assim.</figcaption>
          </figure>
          <figure>
            <ListingPreview src={listingImageSrc(cover)} className="aspect-square w-full max-w-40 rounded-xl border border-border bg-white object-contain" />
            <figcaption className="mt-1.5 text-xs text-muted">Dentro do anúncio, a foto inteira aparece.</figcaption>
          </figure>
        </div>
      ) : null}
      {photos.length > 1 ? (
        <ul className="flex flex-wrap gap-2">
          {photos.slice(1).map((image, index) => (
            <li key={`${image}-${index}`} className="w-20">
              <ListingPreview src={listingImageSrc(image)} className="aspect-square w-full rounded-lg border border-border object-cover" />
            </li>
          ))}
        </ul>
      ) : null}
      {photos.length > 0 ? (
        <Button type="button" variant="secondary" onClick={() => onChange(photos.slice(0, -1))}>
          Remover a última foto
        </Button>
      ) : null}
    </div>
  );
}
