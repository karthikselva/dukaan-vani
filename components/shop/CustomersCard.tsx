import { addCustomer, recordPayment, removeCustomer, setCreditEnabled, updateCustomerCredit, updateCustomerLanguage } from '@/app/actions';
import { LANGUAGES } from '@/lib/languages';
import { Badge, btn, btnDanger, btnGhost, Card, input, rupees } from '@/components/ui';
import type { Customer, Shop } from '@/lib/types';

/** Customer onboarding: secret phrase for phone verification, credit limit, balance owed. */
export function CustomersCard({ shop, customers }: { shop: Shop; customers: Customer[] }) {
  const hidden = <input type="hidden" name="shopId" value={shop._id} />;
  return (
    <Card
      title={`Customers (${customers.length})`}
      action={
        <form action={setCreditEnabled} className="flex items-center gap-2 text-sm">
          {hidden}
          <input type="hidden" name="enabled" value={shop.creditEnabled ? 'false' : 'true'} />
          <span className="text-stone-600">Credit {shop.creditEnabled ? <Badge tone="green">on</Badge> : <Badge>off</Badge>}</span>
          <button className={btnGhost}>{shop.creditEnabled ? 'Turn off' : 'Turn on'}</button>
        </form>
      }
    >
      <p className="mb-3 text-xs text-stone-500">
        Callers say their secret phrase to be recognised (phones send no caller ID). Unverified callers can still order, without credit, and you confirm those orders.
      </p>
      {customers.length > 0 && (
        <div className="mb-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-stone-500">
              <tr>
                <th className="py-2">Customer</th>
                <th>Secret phrase</th>
                <th>Language</th>
                <th>Credit limit ₹ (blank = none)</th>
                <th>Owes</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {customers.map((c) => (
                <tr key={c._id}>
                  <td className="py-2 font-medium">{c.name}</td>
                  <td className="font-mono text-xs text-stone-600">{c.phrase}</td>
                  <td>
                    <form action={updateCustomerLanguage} className="flex gap-1">
                      {hidden}
                      <input type="hidden" name="customerId" value={c._id} />
                      <select name="language" defaultValue={c.language ?? 'en'} className={`${input} w-28`}>
                        {LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                      <button className={btnGhost}>Set</button>
                    </form>
                  </td>
                  <td>
                    <form action={updateCustomerCredit} className="flex gap-1">
                      {hidden}
                      <input type="hidden" name="customerId" value={c._id} />
                      <input name="creditLimit" type="number" min="0" step="50" defaultValue={c.creditLimit ?? ''} className={`${input} w-24`} disabled={!shop.creditEnabled} />
                      <button className={btnGhost} disabled={!shop.creditEnabled}>
                        Save
                      </button>
                    </form>
                  </td>
                  <td>
                    {c.balance > 0 ? (
                      <form action={recordPayment} className="flex items-center gap-1">
                        {hidden}
                        <input type="hidden" name="customerId" value={c._id} />
                        <span className="tabular-nums">{rupees(c.balance)}</span>
                        <input name="amount" type="number" min="1" placeholder="paid ₹" className={`${input} w-20`} />
                        <button className={btnGhost}>Record</button>
                      </form>
                    ) : (
                      <span className="text-stone-400">—</span>
                    )}
                  </td>
                  <td className="text-right">
                    <form action={removeCustomer}>
                      {hidden}
                      <input type="hidden" name="customerId" value={c._id} />
                      <button className={btnDanger}>Remove</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form action={addCustomer} className="grid gap-2 sm:grid-cols-[1fr_1fr_120px_120px_auto]">
        {hidden}
        <input name="name" required placeholder="Customer name" className={input} />
        <input name="phrase" required placeholder="Secret phrase, e.g. blue mango" className={input} />
        <select name="language" defaultValue="en" className={input} aria-label="Language">
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <input name="creditLimit" type="number" min="0" step="50" placeholder="Credit ₹" className={input} disabled={!shop.creditEnabled} />
        <button className={btn}>Add customer</button>
      </form>
    </Card>
  );
}
