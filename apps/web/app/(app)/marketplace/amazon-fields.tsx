import type { ListingAttribute } from '@kommex/contracts';

import { Field, Input, Textarea } from '@/components/ui/fields';

export function amazonExtraAttributes(input: {
  bullets: string;
  manufacturer: string;
  searchTerms: string;
  color: string;
  size: string;
}): ListingAttribute[] {
  const bullets = input.bullets
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 5)
    .map((value) => ({ id: 'bullet_point', value }));
  const extras = (
    [
      ['manufacturer', input.manufacturer],
      ['generic_keyword', input.searchTerms],
      ['color', input.color],
      ['size', input.size],
    ] as const
  ).flatMap(([id, value]) => (value.trim() ? [{ id, value: value.trim() }] : []));
  return [...bullets, ...extras];
}

export function AmazonFields({
  categoryId,
  setCategoryId,
  bullets,
  setBullets,
  manufacturer,
  setManufacturer,
  searchTerms,
  setSearchTerms,
  color,
  setColor,
  size,
  setSize,
  weightKg,
  setWeightKg,
  lengthCm,
  setLengthCm,
  widthCm,
  setWidthCm,
  heightCm,
  setHeightCm,
}: {
  categoryId: string;
  setCategoryId: (value: string) => void;
  bullets: string;
  setBullets: (value: string) => void;
  manufacturer: string;
  setManufacturer: (value: string) => void;
  searchTerms: string;
  setSearchTerms: (value: string) => void;
  color: string;
  setColor: (value: string) => void;
  size: string;
  setSize: (value: string) => void;
  weightKg: string;
  setWeightKg: (value: string) => void;
  lengthCm: string;
  setLengthCm: (value: string) => void;
  widthCm: string;
  setWidthCm: (value: string) => void;
  heightCm: string;
  setHeightCm: (value: string) => void;
}): React.ReactNode {
  return (
    <>
      <div className="sm:col-span-2">
        <h3 className="text-sm font-semibold">Obrigatório</h3>
        <p className="mt-1 text-sm text-muted">
          A Amazon recusa o anúncio sem tipo de produto, título, marca, EAN, condição, preço e uma foto em endereço https público. O envio de foto interno do Kommex não serve neste canal.
        </p>
      </div>
      <Field
        id="amazon-type"
        label="Tipo de produto"
        required
        hint="Letras, números e sublinhado. Exemplo: LUGGAGE."
        info="É o product type da Amazon, não o código de categoria do Mercado Livre. No Seller Central, o tipo aparece em letras maiúsculas, como LUGGAGE ou HOME. A descrição, a marca, o EAN, o preço e a foto https também são obrigatórios e ficam nos campos acima."
      >
        <Input id="amazon-type" value={categoryId} maxLength={80} required onChange={(event) => setCategoryId(event.target.value)} />
      </Field>
      <div className="sm:col-span-2">
        <h3 className="text-sm font-semibold">Recomendado</h3>
        <p className="mt-1 text-sm text-muted">A descrição acima também entra aqui. Estes campos melhoram a busca e o frete, e o anúncio pode sair sem eles.</p>
      </div>
      <div className="sm:col-span-2">
        <Field
          id="amazon-bullets"
          label="Tópicos do anúncio"
          hint="Até cinco linhas. Uma por linha."
          info="São os destaques que a Amazon mostra no anúncio. Escreva um por linha, no máximo cinco."
        >
          <Textarea id="amazon-bullets" value={bullets} maxLength={500} onChange={(event) => setBullets(event.target.value)} />
        </Field>
      </div>
      <Field id="amazon-manufacturer" label="Fabricante" info="Quem fabrica o produto. Pode ser igual à marca.">
        <Input id="amazon-manufacturer" value={manufacturer} maxLength={120} onChange={(event) => setManufacturer(event.target.value)} />
      </Field>
      <Field id="amazon-weight" label="Peso da embalagem (kg)" info="Peso com a embalagem, em quilos. A Amazon usa no cálculo de envio.">
        <Input id="amazon-weight" value={weightKg} inputMode="decimal" onChange={(event) => setWeightKg(event.target.value)} />
      </Field>
      <Field id="amazon-length" label="Comprimento (cm)" info="Comprimento da embalagem, em centímetros. Envie as três medidas juntas.">
        <Input id="amazon-length" value={lengthCm} inputMode="decimal" onChange={(event) => setLengthCm(event.target.value)} />
      </Field>
      <Field id="amazon-width" label="Largura (cm)" info="Largura da embalagem, em centímetros.">
        <Input id="amazon-width" value={widthCm} inputMode="decimal" onChange={(event) => setWidthCm(event.target.value)} />
      </Field>
      <Field id="amazon-height" label="Altura (cm)" info="Altura da embalagem, em centímetros.">
        <Input id="amazon-height" value={heightCm} inputMode="decimal" onChange={(event) => setHeightCm(event.target.value)} />
      </Field>
      <div className="sm:col-span-2">
        <h3 className="text-sm font-semibold">Opcional</h3>
      </div>
      <Field id="amazon-keywords" label="Termos de busca" info="Palavras que o comprador pode digitar e que não precisam estar no título.">
        <Input id="amazon-keywords" value={searchTerms} maxLength={250} onChange={(event) => setSearchTerms(event.target.value)} />
      </Field>
      <Field id="amazon-color" label="Cor" info="Cor principal do produto, se fizer diferença para a compra.">
        <Input id="amazon-color" value={color} maxLength={80} onChange={(event) => setColor(event.target.value)} />
      </Field>
      <Field id="amazon-size" label="Tamanho" info="Tamanho ou medida comercial, como P, M ou 500 ml.">
        <Input id="amazon-size" value={size} maxLength={80} onChange={(event) => setSize(event.target.value)} />
      </Field>
    </>
  );
}
