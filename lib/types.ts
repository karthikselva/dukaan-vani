/**
 * Documents as stored. Ids are 24-char hex strings and dates are ISO strings,
 * so the same shapes work in MongoDB and in the SQLite fallback.
 * Every shop-owned document carries `shopId` (the tenant key).
 */

export interface Doc {
  _id: string;
}

/** A person who can sign in. Super admins manage the global catalog. */
export interface User extends Doc {
  email: string;
  name: string;
  isSuperAdmin: boolean;
  createdAt: string;
}

export interface Shop extends Doc {
  name: string;
  address?: string;
  createdBy: string;
  createdAt: string;
}

/** Shop administrators are stored by email so they can be added before they first sign in. */
export interface ShopMember extends Doc {
  shopId: string;
  email: string;
  role: 'owner' | 'admin';
  addedAt: string;
}

/**
 * One product. `shopId: null` = global catalog (super admin only);
 * otherwise a shop-specific product that never enters the global pool.
 */
export interface Product extends Doc {
  shopId: string | null;
  name: string;
  brand?: string;
  /** Pack size, e.g. "500 ml", "1 kg". */
  variant?: string;
  category: string;
  mrp?: number;
  aliases: string[];
  createdBy: string;
  createdAt: string;
}

/** A product a shop sells. `qty: null` means stock is not tracked. */
export interface Listing extends Doc {
  shopId: string;
  productId: string;
  price: number | null;
  qty: number | null;
  updatedAt: string;
}

/**
 * in_stock: shop tracks stock and had enough when ordered.
 * not_tracked: shop sells it but has no stock count, so the order is taken as is.
 * not_checked: free-text item at a shop with no inventory loaded.
 */
export type Stock = 'in_stock' | 'not_tracked' | 'not_checked';

export interface OrderLine {
  listingId?: string;
  productId?: string;
  name: string;
  qty: number;
  price: number | null;
  stock: Stock;
}

export interface ToolEvent {
  at: string;
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
}

/** One simulated call (voice or text). `token` authorises tool calls for this call only. */
export interface CallSession extends Doc {
  token: string;
  shopId: string;
  kind: 'customer' | 'shopkeeper';
  mode: 'voice' | 'text';
  userId: string;
  channel?: string;
  agentId?: string;
  cart: OrderLine[];
  orderId?: string;
  events: ToolEvent[];
  createdAt: string;
  expiresAt: string;
  endedAt?: string;
}

export interface Order extends Doc {
  shopId: string;
  number: number;
  customerName: string;
  note?: string;
  lines: OrderLine[];
  /** null when any line has no price. */
  total: number | null;
  status: 'placed' | 'fulfilled';
  source: 'simulated_call';
  callId: string;
  createdAt: string;
}

/** Something a caller asked for that the shop doesn't list. */
export interface DemandMiss extends Doc {
  shopId: string;
  query: string;
  callId: string;
  at: string;
}
