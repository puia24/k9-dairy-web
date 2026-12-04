import { useState } from 'react';
import { Minus, Plus, Milk } from 'lucide-react';
import { ProductConfig } from '../types';
import {
  formatINR,
  getEffectiveUnitPrice,
  isDhoiProduct,
} from '../lib/pricing';

interface ProductCardProps {
  product: ProductConfig;
  quantity: number;
  combinedDhoiQty?: number;
  isStoreOpen: boolean;
  onChangeQuantity: (nextQty: number) => void;
}

export function ProductCard({
  product,
  quantity,
  combinedDhoiQty,
  isStoreOpen,
  onChangeQuantity,
}: ProductCardProps) {
  const [imgError, setImgError] = useState(false);
  const isDhoi = isDhoiProduct(product.id);
  const { unitPrice, bulkApplied, hasBulkTier } = getEffectiveUnitPrice(
    product,
    quantity,
    combinedDhoiQty
  );

  const outOfStock = product.stock <= 0;
  const maxOrderable = Math.max(0, product.stock);
  const disabled = !isStoreOpen || outOfStock;

  const effectiveQtyForTier = isDhoi
    ? Math.max(quantity, combinedDhoiQty ?? quantity)
    : quantity;
  const cupsNeededForBulk =
    hasBulkTier && effectiveQtyForTier < product.bulkMinQty
      ? product.bulkMinQty - effectiveQtyForTier
      : 0;

  const setClamped = (val: number) => {
    const clean = Math.max(0, Math.min(maxOrderable, Math.floor(val || 0)));
    onChangeQuantity(clean);
  };

  return (
    <article className="bg-white rounded-2xl border border-[#D5E0EC] overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
      {/* 5:3 Product Label Media */}
      <div className="relative aspect-[5/3] w-full bg-[#FAF5E9] overflow-hidden border-b border-[#EAF0F6]">
        {!imgError ? (
          <img
            src={product.image}
            alt={`${product.name} wholesale cup by K9 Dairy Delights`}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-contain block"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#F6F9FC] to-[#F4E8CF] text-[#4E657E]">
            <Milk className="w-9 h-9 text-[#1D4B7A]/70" />
            <span className="text-sm font-medium">{product.name}</span>
          </div>
        )}
      </div>

      {/* Card Content */}
      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#4E657E]">Wholesale {product.unit}</span>
            <span
              className={`font-semibold ${
                outOfStock
                  ? 'text-[#991B1B]'
                  : product.stock <= 30
                  ? 'text-[#B45309]'
                  : 'text-[#166534]'
              }`}
            >
              {outOfStock
                ? 'Out of stock'
                : product.stock <= 30
                ? 'Low Stock'
                : 'In Stock'}
            </span>
          </div>

          <h3 className="mt-1.5 text-xl font-semibold text-[#132B45] tracking-tight">
            {product.name}
          </h3>
          <p className="mt-1 text-sm text-[#4E657E] leading-relaxed">
            {product.subtitle}
          </p>

          {/* Dynamic Wholesale Pricing Row */}
          <div className="mt-4 pt-4 border-t border-[#EAF0F6] flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-[#132B45]">
                {formatINR(unitPrice)}
              </span>
              <span className="text-xs text-[#4E657E]">/ {product.unit}</span>
              {bulkApplied && (
                <span className="text-xs text-[#4E657E] line-through">
                  {formatINR(product.price)}
                </span>
              )}
            </div>

            {quantity > 0 && (
              <span className="text-sm font-semibold text-[#1D4B7A] tabular-nums">
                {formatINR(quantity * unitPrice)}
              </span>
            )}
          </div>

          {hasBulkTier && (
            <p className="mt-1.5 text-xs tabular-nums font-medium">
              {bulkApplied ? (
                <span className="text-[#166534]">
                  {quantity > 0
                    ? `Bulk rate active: ${formatINR(product.bulkPrice)}/${product.unit} (${product.bulkMinQty}+ ${isDhoi ? 'Dhoi ' : ''}cups)`
                    : `Bulk rate unlocked: ${formatINR(product.bulkPrice)}/${product.unit} (${product.bulkMinQty}+ combined Dhoi)`}
                </span>
              ) : effectiveQtyForTier > 0 ? (
                <span className="text-[#1D4B7A]">
                  Add {cupsNeededForBulk} more{' '}
                  {isDhoi ? 'Dhoi ' : ''}
                  {cupsNeededForBulk === 1 ? 'cup' : 'cups'} for{' '}
                  {formatINR(product.bulkPrice)}/{product.unit}
                </span>
              ) : (
                <span className="text-[#4E657E]">
                  Drops to {formatINR(product.bulkPrice)}/{product.unit} for{' '}
                  {product.bulkMinQty}+ {isDhoi ? 'combined Dhoi ' : ''}cups
                </span>
              )}
            </p>
          )}
        </div>

        {/* Wholesale Quantity Controls (44px+ thumb targets) */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled || quantity <= 0}
              onClick={() => setClamped(quantity - 1)}
              aria-label={`Decrease ${product.name} quantity`}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-[#132B45] hover:bg-[#EAF2FA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>

            <label className="sr-only" htmlFor={`qty-${product.id}`}>
              {product.name} quantity
            </label>
            <input
              id={`qty-${product.id}`}
              type="number"
              inputMode="numeric"
              min={0}
              max={maxOrderable}
              disabled={disabled}
              value={quantity === 0 ? '' : quantity}
              placeholder="0"
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                setClamped(Number.isNaN(parsed) ? 0 : parsed);
              }}
              className="flex-1 min-h-[44px] w-full text-center font-mono text-base font-semibold tabular-nums rounded-xl border border-[#D5E0EC] bg-white text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35 focus:border-[#1D4B7A] disabled:bg-[#EAF0F6]"
            />

            <button
              type="button"
              disabled={disabled || quantity >= maxOrderable}
              onClick={() => setClamped(quantity + 1)}
              aria-label={`Increase ${product.name} quantity`}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-[#132B45] hover:bg-[#EAF2FA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[5, 10, 20].map((batch) => (
              <button
                key={batch}
                type="button"
                disabled={disabled || quantity >= maxOrderable}
                onClick={() => setClamped(quantity + batch)}
                className="min-h-[40px] rounded-lg border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-xs font-semibold text-[#132B45] tabular-nums disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
              >
                +{batch} cups
              </button>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
