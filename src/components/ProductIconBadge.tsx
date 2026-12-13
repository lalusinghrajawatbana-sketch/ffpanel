import { useState } from 'react';
import { Crown, Crosshair, Smartphone, Wrench, Zap } from 'lucide-react';
import type { ProductColor, ProductIcon } from '../types/marketplace';

const ICON_MAP = {
  crown: Crown,
  tools: Wrench,
  zap: Zap,
  target: Crosshair,
  smartphone: Smartphone,
};

interface Props {
  name: string;
  thumbnailUrl?: string;
  icon: ProductIcon;
  color: ProductColor;
  size?: 'sm' | 'md' | 'lg';
}

export function ProductIconBadge({
  name,
  thumbnailUrl,
  icon,
  color,
  size = 'md',
}: Props) {
  const [imgFailed, setImgFailed] = useState(false);
  const Icon = ICON_MAP[icon] || Smartphone;

  const sizeClass =
    size === 'sm'
      ? 'w-11 h-11 rounded-xl'
      : size === 'lg'
        ? 'w-20 h-20 rounded-2xl'
        : 'w-[68px] h-[68px] rounded-[18px]';

  const iconSize = size === 'sm' ? 20 : size === 'lg' ? 40 : 34;

  if (thumbnailUrl && !imgFailed) {
    return (
      <div
        className={`${sizeClass} overflow-hidden border border-[#5a3b7a] bg-[#130b20] shrink-0`}
      >
        <img
          src={thumbnailUrl}
          alt={`${name} logo`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} border grid place-items-center shrink-0 ff-icon-${color}`}
      aria-hidden="true"
    >
      <Icon size={iconSize} strokeWidth={1.85} />
    </div>
  );
}
