import { addShopAdmin, removeShopAdmin, setCreditEnabled } from '@/app/actions';
import { Badge, btn, input, Panel } from '@/components/ui';
import type { Shop, ShopMember } from '@/lib/types';
import { ShopForm } from './ShopForm';

/** Settings tab: the credit switch and shop admins. */
export function SettingsTab({ shop, admins, back }: { shop: Shop; admins: ShopMember[]; back: string }) {
  const on = Boolean(shop.creditEnabled);
  return (
    <div className="max-w-2xl space-y-4">
      <Panel className="p-4">
        <ShopForm action={setCreditEnabled} shopId={shop._id} back={back} className="flex items-center justify-between gap-4">
          <input type="hidden" name="enabled" value={on ? 'false' : 'true'} />
          <div>
            <h3 className="font-semibold">Credit (khata)</h3>
            <p className="text-sm text-stone-500">Verified customers can order on their account, within their limit. Set limits on the Customers tab.</p>
          </div>
          <button
            role="switch"
            aria-checked={on}
            aria-label={on ? 'Turn credit off' : 'Turn credit on'}
            title={on ? 'Credit is on: click to turn off' : 'Credit is off: click to turn on'}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-emerald-600' : 'bg-stone-300'}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'right-0.5' : 'left-0.5'}`} />
          </button>
        </ShopForm>
      </Panel>
      <Panel className="p-4">
        <h3 className="mb-2 font-semibold">Shop admins</h3>
        <ul className="divide-y divide-stone-100 text-sm">
          {admins.map((m) => (
            <li key={m._id} className="flex items-center justify-between gap-2 py-2">
              <span className="min-w-0 truncate">
                {m.email} <Badge>{m.role}</Badge>
              </span>
              <ShopForm action={removeShopAdmin} shopId={shop._id} back={back}>
                <input type="hidden" name="memberId" value={m._id} />
                <button className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50">Remove</button>
              </ShopForm>
            </li>
          ))}
        </ul>
        <ShopForm action={addShopAdmin} shopId={shop._id} back={back} className="mt-3 flex gap-2">
          <input name="email" type="email" required placeholder="admin@email.com" className={`${input} min-w-0 flex-1`} aria-label="New admin email" />
          <button className={btn}>Add admin</button>
        </ShopForm>
        <p className="mt-1 text-xs text-stone-500">They get access when they sign in with that email.</p>
      </Panel>
    </div>
  );
}
