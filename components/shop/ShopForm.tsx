import type { ReactNode } from 'react';

/**
 * A form posting to a shop server action. Carries the shop id and `back`
 * (the URL the user is on), so an error returns to the same tab and filters.
 */
export function ShopForm({
  action,
  shopId,
  back,
  children,
  className,
}: {
  action: (f: FormData) => Promise<void>;
  shopId: string;
  back: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <form action={action} className={className}>
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="back" value={back} />
      {children}
    </form>
  );
}
