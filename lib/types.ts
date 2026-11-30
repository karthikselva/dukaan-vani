/**
 * Documents as stored. Ids are 24-char hex strings and dates are ISO strings,
 * so the same shapes work in MongoDB and in JSON seed files.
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
  /** Lets verified customers order on credit, up to their limit. */
  creditEnabled?: boolean;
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
 * A shop's regular customer, added by the shopkeeper. Callers prove who they
 * are with the secret phrase (phone calls carry no caller ID).
 */
export interface Customer extends Doc {
  shopId: string;
  name: string;
  /** Stored normalised (lowercase words) so spoken variants still match; see lib/phrase.ts. */
  phrase: string;
  /** null = no credit for this customer. */
  creditLimit: number | null;
  /** Amount owed to the shop, in rupees. Grows when a credit order is fulfilled. */
  balance: number;
  language?: string;
  /** Links a simulated-login customer to this record (for the phrase hint on /call). */
  email?: string;
  createdAt: string;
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
  /** Set once the caller says a matching secret phrase. */
  customerId?: string;
  verifyAttempts?: number;
  mode: 'voice' | 'text';
  /** 'phone': a real call through the ESP32 phone line (/api/device/start); absent: browser simulation. */
  source?: 'phone';
  /** Call language code (lib/languages.ts); voice only. */
  language?: string;
  userId: string;
  channel?: string;
  agentId?: string;
  cart: OrderLine[];
  orderId?: string;
  events: ToolEvent[];
  /** Voice calls: what was said, saved from Agora when the call ends. */
  transcript?: { role: 'user' | 'assistant'; text: string }[];
  createdAt: string;
  expiresAt: string;
  /**
   * Voice: the server heard a goodbye in the transcript (lib/hangup.ts) and the
   * call should end. The browser hangs up once the agent stops speaking.
   */
  hangupAt?: string;
  /** Phone line: the chip's audio stats for the call and the settings it ran with (lib/device-tune.ts). */
  audio?: { stats?: import('./device-tune').CallAudioStats; tune?: Record<string, number>; settingsVersion?: number };
  /** Who said it and what, for the call log. */
  hangup?: { by: 'caller' | 'agent'; phrase: string };
  /** Transcript lines already checked for a goodbye and final (all but the newest, which may still grow). */
  transcriptChecked?: number;
  endedAt?: string;
}

/** Phone-line audio settings (lib/device-tune.ts), one document `_id: 'phone'`. */
export interface DeviceSettingsDoc extends Doc {
  /** Bumped on every save; the chip reports the version it runs. */
  version: number;
  tune: Record<string, number>;
  language: string;
  updatedAt?: string;
  updatedBy?: 'website' | 'chip';
  /** Last time the chip synced, and the version it then had. */
  chipSeenAt?: string;
  chipVersion?: number;
}

export type OrderStatus = 'placed' | 'confirmed' | 'fulfilled' | 'cancelled';

export interface Order extends Doc {
  shopId: string;
  number: number;
  customerName: string;
  /** Present when the caller verified with their secret phrase. */
  customerId?: string;
  verified: boolean;
  payment: 'credit' | 'pay_on_delivery';
  /**
   * Unverified callers and items whose availability wasn't checked need the
   * shopkeeper to confirm before the order can be fulfilled.
   */
  needsConfirmation: boolean;
  note?: string;
  lines: OrderLine[];
  /** null when any line has no price. */
  total: number | null;
  status: OrderStatus;
  source: 'simulated_call' | 'phone_call' | 'seed';
  callId?: string;
  createdAt: string;
  confirmedAt?: string;
  fulfilledAt?: string;
  cancelledAt?: string;
}

/** Something a caller asked for that the shop doesn't list. */
export interface DemandMiss extends Doc {
  shopId: string;
  query: string;
  callId?: string;
  at: string;
}
