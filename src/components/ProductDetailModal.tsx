import { useState } from 'react';
import {
  CheckCircle2,
  FileArchive,
  ShieldCheck,
  ShoppingCart,
  Tag,
  X,
} from 'lucide-react';
import type { Product } from '../types/marketplace';
import { formatFileSize, formatINR } from '../lib/marketplaceLogic';
import { ProductIconBadge } from './ProductIconBadge';

interface Props {
  product: Product | null;
  onClose: () => void;
  onBuyNow: (product: Product) => void;
}

export function ProductDetailModal({ product, onClose, onBuyNow }: Props) {
  const [activeShot, setActiveShot] = useState(0);

  if (!product) return null;

  const shots = product.screenshots || [];
  const currentShot = shots[activeShot] || shots[0] || '';
  const savings =
    product.oldPrice && product.oldPrice > product.price
      ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-40 bg-[#030207]/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#140e1d] border border-[#7337a6] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#34214b] sticky top-0 bg-[#140e1d]/95 backdrop-blur-md z-10">
          <div className="flex items-center gap-3 min-w-0">
            <ProductIconBadge
              name={product.name}
              thumbnailUrl={product.thumbnailUrl}
              icon={product.icon}
              color={product.color}
              size="sm"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#c45cff] tracking-wider uppercase">
                {product.category} · {product.version}
              </p>
              <h2
                id="product-detail-title"
                className="font-display text-xl font-bold text-white truncate"
              >
                {product.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="w-9 h-9 rounded-lg border border-[#3e2b50] text-[#d6c9e6] hover:text-white hover:border-[#b73cf2] grid place-items-center cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Screenshots gallery */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#3b2a50] bg-[#0b0812]">
              {currentShot ? (
                <img
                  src={currentShot}
                  alt={`${product.name} screenshot ${activeShot + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <ProductIconBadge
                    name={product.name}
                    thumbnailUrl={product.thumbnailUrl}
                    icon={product.icon}
                    color={product.color}
                    size="lg"
                  />
                  <p className="text-sm font-semibold text-[#e8def5]">{product.name}</p>
                  <p className="text-xs text-[#9f93ad]">Official digital package preview</p>
                </div>
              )}
            </div>

            {shots.length > 1 && (
              <div className="grid grid-cols-4 gap-2.5">
                {shots.map((url, idx) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setActiveShot(idx)}
                    aria-label={`View screenshot ${idx + 1}`}
                    className={`aspect-video rounded-lg overflow-hidden border transition-all cursor-pointer ${
                      activeShot === idx
                        ? 'border-[#d11be9] ring-2 ring-[#d11be9]/40'
                        : 'border-[#3b2a50] opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={url}
                      alt={`${product.name} thumbnail ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Contiguous Purchase Module */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-baseline gap-3">
                <span className="font-mono-tabular text-3xl font-bold text-[#e68aff]">
                  {formatINR(product.price)}
                </span>
                {product.oldPrice && product.oldPrice > product.price && (
                  <>
                    <del className="font-mono-tabular text-base text-[#7c708a]">
                      {formatINR(product.oldPrice)}
                    </del>
                    <span className="text-xs font-bold text-emerald-400">
                      Save {savings}%
                    </span>
                  </>
                )}
              </div>

              <p className="text-sm text-[#c8bdd5] leading-relaxed">{product.description}</p>

              <div className="border-t border-b border-[#34214b] py-3.5 space-y-2.5 text-xs text-[#c8bdd5]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9f93ad] flex items-center gap-1.5">
                    <Tag size={14} className="text-[#c45cff]" /> Version
                  </span>
                  <span className="font-mono-tabular font-semibold text-white">
                    {product.version}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9f93ad] flex items-center gap-1.5">
                    <FileArchive size={14} className="text-[#c45cff]" /> Package File
                  </span>
                  <span className="font-mono-tabular text-white truncate max-w-[190px]">
                    {product.fileName || 'Digital Archive (.zip)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9f93ad] flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-[#c45cff]" /> Delivery
                  </span>
                  <span className="text-white font-medium">
                    Protected download ({formatFileSize(product.fileSize)})
                  </span>
                </div>
              </div>

              <ul className="space-y-2 text-xs text-[#b8acc7]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                  Verified UPI payment with manual admin approval
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                  Short-lived signed download link bound to your order
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                  Lawful, authorized digital utility package
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  onBuyNow(product);
                  onClose();
                }}
                className="ff-primary-btn w-full py-3.5 px-5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShoppingCart size={17} />
                Buy Now — {formatINR(product.price)}
              </button>
              <p className="text-[11px] text-[#8d7fa0] text-center">
                Scan seller UPI QR at checkout and submit UTR + screenshot for verification.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
