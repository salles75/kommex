import type { MarketplaceChannel } from '@kommex/contracts';
import Image from 'next/image';

const SOURCE: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: '/brands/mercado-livre.png',
  SHOPEE: '/brands/shopee.png',
  AMAZON: '/brands/amazon.png',
};

export function ChannelLogo({
  channel,
  compact = false,
}: {
  channel: MarketplaceChannel;
  compact?: boolean;
}): React.ReactNode {
  const tall = channel === 'SHOPEE' && !compact;
  const height = compact ? '2rem' : tall ? '4.25rem' : '3.25rem';
  return (
    <span
      className={`flex items-center justify-center ${compact ? 'h-10' : 'h-20'} ${
        channel === 'AMAZON' ? 'mx-auto w-fit rounded-lg bg-white px-4' : 'w-full'
      }`}
    >
      <Image
        src={SOURCE[channel]}
        alt=""
        width={220}
        height={80}
        className="w-auto max-w-full object-contain"
        style={{ width: 'auto', height, maxWidth: '100%' }}
      />
    </span>
  );
}
