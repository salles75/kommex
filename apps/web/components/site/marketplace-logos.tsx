import Image from 'next/image';

const channels = [
  {
    id: 'mercado-livre',
    name: 'Mercado Livre',
    src: '/brands/mercado-livre.png',
    imgClass: 'h-9 w-auto object-contain',
  },
  {
    id: 'shopee',
    name: 'Shopee',
    src: '/brands/shopee.png',
    imgClass: 'h-9 w-auto object-contain',
  },
  {
    id: 'amazon',
    name: 'Amazon',
    src: '/brands/amazon.png',
    imgClass: 'site-logo-amazon h-7 w-auto max-w-[112px] object-contain',
  },
] as const;

export function MarketplaceLogos(): React.ReactNode {
  return (
    <div className="grid grid-cols-3 gap-3 sm:gap-4">
      {channels.map((channel) => (
        <div
          key={channel.id}
          className="flex flex-col items-center justify-center rounded-2xl border border-border bg-background px-4 py-5"
        >
          <div className="flex h-11 w-full items-center justify-center">
            <Image
              src={channel.src}
              alt={channel.name}
              width={160}
              height={48}
              className={channel.imgClass}
            />
          </div>
          <span className="mt-3 text-sm font-semibold text-foreground">{channel.name}</span>
        </div>
      ))}
    </div>
  );
}
