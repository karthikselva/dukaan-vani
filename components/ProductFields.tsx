import { CATEGORIES } from '@/lib/categories';
import { input } from './ui';

/** Shared fields for a global or shop-only product. */
export function ProductFields({ withStock = false }: { withStock?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <input name="name" required placeholder="Name, e.g. Toned Milk" className={input} />
      <input name="brand" placeholder="Brand, e.g. Nandini" className={input} />
      <input name="variant" placeholder="Pack size, e.g. 500 ml" className={input} />
      <select name="category" className={input} defaultValue="Other">
        {CATEGORIES.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <input name="mrp" type="number" min="0" step="0.5" placeholder="MRP ₹" className={input} />
      <input name="aliases" placeholder="Other names, comma separated (doodh, haalu)" className={input} />
      {withStock && (
        <>
          <input name="price" type="number" min="0" step="0.5" placeholder="Your price ₹ (default MRP)" className={input} />
          <input name="qty" type="number" min="0" step="1" placeholder="Stock qty (blank = not tracked)" className={input} />
        </>
      )}
    </div>
  );
}
