import { CATEGORIES } from '@/lib/categories';
import type { Product } from '@/lib/types';
import { input } from './ui';

/** Shared fields for a global or shop-only product. `defaults` pre-fills them (edit, or a category being viewed). */
export function ProductFields({ withStock = false, defaults = {} }: { withStock?: boolean; defaults?: Partial<Pick<Product, 'name' | 'brand' | 'variant' | 'category' | 'mrp' | 'aliases'>> }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <input name="name" required placeholder="Name, e.g. Toned Milk" defaultValue={defaults.name} className={input} aria-label="Name" />
      <input name="brand" placeholder="Brand, e.g. Nandini" defaultValue={defaults.brand} className={input} aria-label="Brand" />
      <input name="variant" placeholder="Pack size, e.g. 500 ml" defaultValue={defaults.variant} className={input} aria-label="Pack size" />
      <select name="category" className={input} defaultValue={defaults.category ?? 'Other'} aria-label="Category">
        {CATEGORIES.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <input name="mrp" type="number" min="0" step="0.5" placeholder="MRP ₹" defaultValue={defaults.mrp ?? ''} className={input} aria-label="MRP" />
      <input name="aliases" placeholder="Other names, comma separated (doodh, haalu)" defaultValue={defaults.aliases?.join(', ')} className={input} aria-label="Other names" />
      {withStock && (
        <>
          <input name="price" type="number" min="0" step="0.5" placeholder="Your price ₹ (default MRP)" className={input} aria-label="Your price" />
          <input name="qty" type="number" min="0" step="1" placeholder="Stock qty (blank = not tracked)" className={input} aria-label="Stock" />
        </>
      )}
    </div>
  );
}
