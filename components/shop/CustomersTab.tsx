import { addCustomer, recordPayment, removeCustomer, updateCustomerCredit, updateCustomerLanguage } from '@/app/actions';
import { btn, btnGhost, btnSm, input, menuItem, MoreMenu, Panel, rupees } from '@/components/ui';
import { language, LANGUAGES } from '@/lib/languages';
import type { Customer, Shop } from '@/lib/types';
import { ShopForm } from './ShopForm';

const LanguageOptions = () =>
  LANGUAGES.map((l) => (
    <option key={l.code} value={l.code}>
      {l.name}
    </option>
  ));

/** Customers tab: one card per customer (phrase, language, credit), add form folded. */
export function CustomersTab({ shop, customers, back }: { shop: Shop; customers: Customer[]; back: string }) {
  const id = shop._id;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <p className="min-w-60 flex-1 text-sm text-stone-500">
          Callers say their secret phrase to be recognised (phones send no caller ID). Others can still order, without credit; you confirm those orders.
        </p>
        <details className="group w-full text-right sm:w-auto">
          <summary className={`${btn} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
            <span className="group-open:hidden">+ Add customer</span>
            <span className="hidden group-open:inline">Close</span>
          </summary>
          <Panel className="mt-2 border-emerald-200 p-4 text-left sm:w-96">
            <ShopForm action={addCustomer} shopId={id} back={back} className="grid gap-2">
              <input name="name" required placeholder="Customer name" className={input} />
              <input name="phrase" required placeholder="Secret phrase, e.g. blue mango" className={input} />
              <div className="grid grid-cols-2 gap-2">
                <select name="language" defaultValue="en" className={input} aria-label="Language">
                  <LanguageOptions />
                </select>
                <input
                  name="creditLimit"
                  type="number"
                  min="0"
                  step="50"
                  placeholder={shop.creditEnabled ? 'Credit limit ₹' : 'Credit is off'}
                  className={input}
                  disabled={!shop.creditEnabled}
                  aria-label="Credit limit"
                />
              </div>
              <button className={btn}>Add customer</button>
              <p className="text-xs text-stone-500">The phrase needs two or more words and must not sound like another customer’s.</p>
            </ShopForm>
          </Panel>
        </details>
      </div>

      {customers.length === 0 ? (
        <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">No customers yet. Add your regulars so they can order on the phone by name.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {customers.map((c) => {
            const hidden = <input type="hidden" name="customerId" value={c._id} />;
            return (
              <li key={c._id}>
                <Panel className="h-full p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{c.name}</span>
                    <MoreMenu label={`Edit ${c.name}`} wide>
                      <div className="space-y-3 p-2">
                        <ShopForm action={updateCustomerLanguage} shopId={id} back={back}>
                          {hidden}
                          <label className="mb-1 block text-xs text-stone-500">Language</label>
                          <div className="flex gap-1">
                            <select name="language" defaultValue={c.language ?? 'en'} className={`${input} flex-1`}>
                              <LanguageOptions />
                            </select>
                            <button className={btnGhost}>Set</button>
                          </div>
                        </ShopForm>
                        <ShopForm action={updateCustomerCredit} shopId={id} back={back}>
                          {hidden}
                          <label className="mb-1 block text-xs text-stone-500">Credit limit ₹ (blank = none){!shop.creditEnabled && ' · credit is off'}</label>
                          <div className="flex gap-1">
                            <input name="creditLimit" type="number" min="0" step="50" defaultValue={c.creditLimit ?? ''} className={`${input} w-0 flex-1`} disabled={!shop.creditEnabled} />
                            <button className={btnGhost} disabled={!shop.creditEnabled}>
                              Save
                            </button>
                          </div>
                        </ShopForm>
                      </div>
                      <div className="my-1 border-t border-stone-100" />
                      <ShopForm action={removeCustomer} shopId={id} back={back}>
                        {hidden}
                        <button className={`${menuItem} text-red-700`}>Remove customer</button>
                      </ShopForm>
                    </MoreMenu>
                  </div>
                  <p className="mt-1 text-sm text-stone-600">
                    <span className="font-mono">“{c.phrase}”</span> · {language(c.language).name}
                  </p>
                  {c.creditLimit === null && c.balance <= 0 ? (
                    <p className="mt-3 text-sm text-stone-400">No credit</p>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <div className="text-xs text-stone-500">Owes{c.creditLimit !== null && ' / limit'}</div>
                        <div className="text-lg font-semibold tabular-nums">
                          {rupees(c.balance)}
                          {c.creditLimit !== null && <span className="text-sm font-normal text-stone-400"> / {rupees(c.creditLimit)}</span>}
                        </div>
                      </div>
                      {c.balance > 0 && (
                        <details className="group">
                          <summary className={`${btnSm} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>Record payment</summary>
                          <ShopForm action={recordPayment} shopId={id} back={back} className="mt-2 flex gap-1">
                            {hidden}
                            <input name="amount" type="number" min="1" max={c.balance} placeholder="paid ₹" className={`${input} w-24`} autoFocus aria-label="Amount paid" />
                            <button className={btn}>Save</button>
                          </ShopForm>
                        </details>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
