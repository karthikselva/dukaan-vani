'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { clearSession, ensureUser, loginAs, normalizeEmail, requireShopAdmin, requireSuperAdmin, requireUser } from '@/lib/auth';
import { CATEGORIES } from '@/lib/categories';
import { language } from '@/lib/languages';
import { cols, isId, newId, now, SEED } from '@/lib/db';
import { saveDeviceSettings } from '@/lib/device-settings';
import { TUNE_FIELDS } from '@/lib/device-tune';
import { cancelOrder, confirmOrder, fulfilOrder } from '@/lib/orders';
import { isStrongEnough, normalizePhrase, phraseMatches } from '@/lib/phrase';
import { DuplicateKeyError } from '@/lib/store/store';
import type { Product } from '@/lib/types';

function fail(path: string, message: string): never {
  redirect(`${path}${path.includes('?') ? '&' : '?'}error=${encodeURIComponent(message)}`);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

/**
 * Where an error sends the user: the page they posted from (a hidden `back`
 * field, e.g. "/shops/x?tab=stock") when it is under `base`, else `base`.
 * Keeps the shop tab or catalog selection the user was on.
 */
function back(f: FormData, base: string) {
  const b = str(f, 'back');
  return b === base || b.startsWith(`${base}?`) ? b : base;
}
const shopPath = (f: FormData, shopId: string) => back(f, `/shops/${shopId}`);

/** "" -> null (not tracked / not set); otherwise a non-negative number. */
function optionalNumber(f: FormData, k: string, path: string): number | null {
  const raw = str(f, k);
  if (raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) fail(path, `${k} must be a number of 0 or more`);
  return n;
}

function productFromForm(f: FormData, path: string): Pick<Product, 'name' | 'brand' | 'variant' | 'category' | 'mrp' | 'aliases'> {
  const name = str(f, 'name');
  if (!name) fail(path, 'Product name is required');
  const category = str(f, 'category');
  return {
    name,
    brand: str(f, 'brand') || undefined,
    variant: str(f, 'variant') || undefined,
    category: (CATEGORIES as readonly string[]).includes(category) ? category : 'Other',
    mrp: optionalNumber(f, 'mrp', path) ?? undefined,
    aliases: str(f, 'aliases').split(',').map((a) => a.trim()).filter(Boolean),
  };
}

// ---- simulated login ----

export async function logoutAction() {
  await clearSession();
  redirect('/login');
}

/** Shopkeeper onboarding: creates the owner (if new) and the shop, then logs in as the owner. */
export async function onboardShop(f: FormData) {
  const name = str(f, 'name');
  if (!name) fail('/login?as=shopkeeper', 'Shop name is required');
  let ownerId: string;
  let ownerEmail: string;
  try {
    const owner = await ensureUser(str(f, 'ownerEmail'), str(f, 'ownerName'));
    ownerId = owner._id;
    ownerEmail = owner.email;
  } catch (e) {
    fail('/login?as=shopkeeper', e instanceof Error ? e.message : 'Invalid owner');
  }
  const { shops, members } = await cols();
  const shopId = newId();
  await shops.insertOne({ _id: shopId, name, address: str(f, 'address') || undefined, createdBy: ownerId, createdAt: now() });
  await members.insertOne({ _id: newId(), shopId, email: ownerEmail, role: 'owner', addedAt: now() });
  await loginAs(ownerId);
  redirect(`/shops/${shopId}`);
}

export async function createCustomer(f: FormData) {
  const name = str(f, 'name');
  if (!name) fail('/login?as=customer', 'Name is required');
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'customer';
  const user = await ensureUser(`${slug}.${newId().slice(-6)}@customers.dukaanvani.local`, name);
  await loginAs(user._id);
  redirect('/call');
}

// ---- super admin: global catalog ----

export async function createGlobalProduct(f: FormData) {
  const user = await requireSuperAdmin();
  const p = productFromForm(f, back(f, '/admin/catalog'));
  await (await cols()).products.insertOne({ _id: newId(), shopId: null, ...p, createdBy: user._id, createdAt: now() });
  revalidatePath('/admin/catalog');
}

/** Edit a global product in place; shops that list it see the change at once. */
export async function updateGlobalProduct(f: FormData) {
  await requireSuperAdmin();
  const id = str(f, 'productId');
  const p = productFromForm(f, back(f, '/admin/catalog'));
  // Blank brand/size/MRP clear the old value (undefined is dropped on save).
  await (await cols()).products.updateOne({ _id: id, shopId: null }, { $set: p });
  revalidatePath('/admin/catalog');
  // Back to the product's details (drop "edit=1").
  redirect(back(f, '/admin/catalog').replace(/([?&])edit=1(&|$)/, (_, a: string, b: string) => (b ? a : '')));
}

export async function deleteGlobalProduct(f: FormData) {
  await requireSuperAdmin();
  const id = str(f, 'productId');
  const { products, listings } = await cols();
  if ((await listings.count({ productId: id })) > 0) fail(back(f, '/admin/catalog'), 'A shop lists this product; remove it from those shops first.');
  await products.deleteOne({ _id: id, shopId: null });
  revalidatePath('/admin/catalog');
}

/** Adds any seed/products.json global products that are missing (matched by id). */
export async function importSeedCatalog() {
  await requireSuperAdmin();
  const { products } = await cols();
  const have = new Set((await products.find({ shopId: null })).map((p) => p._id));
  await products.insertMany(SEED.products.filter((p) => p.shopId === null && !have.has(p._id)));
  revalidatePath('/admin/catalog');
}

// ---- shops & admins ----

export async function createShop(f: FormData) {
  const user = await requireUser();
  const name = str(f, 'name');
  if (!name) fail('/shops', 'Shop name is required');
  const { shops, members } = await cols();
  const shopId = newId();
  await shops.insertOne({ _id: shopId, name, address: str(f, 'address') || undefined, createdBy: user._id, createdAt: now() });
  await members.insertOne({ _id: newId(), shopId, email: user.email, role: 'owner', addedAt: now() });
  redirect(`/shops/${shopId}`);
}

export async function addShopAdmin(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const email = normalizeEmail(str(f, 'email'));
  const path = shopPath(f, shopId);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(path, 'Enter a valid email');
  try {
    await (await cols()).members.insertOne({ _id: newId(), shopId, email, role: 'admin', addedAt: now() });
  } catch (e) {
    if (e instanceof DuplicateKeyError) fail(path, `${email} is already an admin here`);
    throw e;
  }
  revalidatePath(`/shops/${shopId}`);
}

export async function removeShopAdmin(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const { members } = await cols();
  const member = await members.findOne({ _id: str(f, 'memberId'), shopId });
  if (!member) return;
  if (member.role === 'owner' && (await members.count({ shopId, role: 'owner' })) <= 1) fail(shopPath(f, shopId), 'A shop needs at least one owner');
  await members.deleteOne({ _id: member._id });
  revalidatePath(`/shops/${shopId}`);
}

// ---- shop inventory ----

export async function addListingFromCatalog(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  const { products, listings } = await cols();
  const product = await products.findOne({ _id: str(f, 'productId') });
  if (!product || (product.shopId !== null && product.shopId !== shopId)) fail(path, 'Product not found');
  try {
    await listings.insertOne({
      _id: newId(),
      shopId,
      productId: product._id,
      price: optionalNumber(f, 'price', path) ?? product.mrp ?? null,
      qty: optionalNumber(f, 'qty', path),
      updatedAt: now(),
    });
  } catch (e) {
    if (e instanceof DuplicateKeyError) fail(path, 'Already in your inventory');
    throw e;
  }
  revalidatePath(`/shops/${shopId}`);
}

/** A product only this shop sells. It stays out of the global catalog. */
export async function createShopProduct(f: FormData) {
  const shopId = str(f, 'shopId');
  const user = await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  const p = productFromForm(f, path);
  const { products, listings } = await cols();
  const productId = newId();
  await products.insertOne({ _id: productId, shopId, ...p, createdBy: user._id, createdAt: now() });
  await listings.insertOne({
    _id: newId(),
    shopId,
    productId,
    price: optionalNumber(f, 'price', path) ?? p.mrp ?? null,
    qty: optionalNumber(f, 'qty', path),
    updatedAt: now(),
  });
  revalidatePath(`/shops/${shopId}`);
}

export async function updateListing(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  await (await cols()).listings.updateOne(
    { _id: str(f, 'listingId'), shopId },
    { $set: { price: optionalNumber(f, 'price', path), qty: optionalNumber(f, 'qty', path), updatedAt: now() } },
  );
  revalidatePath(`/shops/${shopId}`);
}

export async function removeListing(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const { listings, products } = await cols();
  const listing = await listings.findOne({ _id: str(f, 'listingId'), shopId });
  if (!listing) return;
  await listings.deleteOne({ _id: listing._id });
  // A shop-only product has no use once delisted.
  await products.deleteOne({ _id: listing.productId, shopId });
  revalidatePath(`/shops/${shopId}`);
}

// ---- orders (same rules as the voice tools; see lib/orders.ts) ----

async function orderAction(f: FormData, run: typeof fulfilOrder) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const orderId = str(f, 'orderId');
  if (!isId(orderId)) return;
  const r = await run(shopId, { orderId });
  if (!r.ok) fail(shopPath(f, shopId), r.reason);
  revalidatePath(`/shops/${shopId}`);
}

export async function markFulfilled(f: FormData) {
  await orderAction(f, fulfilOrder);
}

export async function confirmOrderAction(f: FormData) {
  await orderAction(f, confirmOrder);
}

export async function cancelOrderAction(f: FormData) {
  await orderAction(f, cancelOrder);
}

// ---- customers & credit ----

export async function setCreditEnabled(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  await (await cols()).shops.updateOne({ _id: shopId }, { $set: { creditEnabled: str(f, 'enabled') === 'true' } });
  revalidatePath(`/shops/${shopId}`);
}

/** Customer onboarding: name, secret phrase (2+ words, unique in the shop), optional credit limit. */
export async function addCustomer(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  const name = str(f, 'name');
  const rawPhrase = str(f, 'phrase');
  if (!name) fail(path, 'Customer name is required');
  if (!isStrongEnough(rawPhrase)) fail(path, 'The secret phrase needs at least two words, e.g. "blue mango"');
  const phrase = normalizePhrase(rawPhrase);
  const { customers } = await cols();
  const clash = (await customers.find({ shopId })).find((c) => phraseMatches(c.phrase, phrase) || phraseMatches(phrase, c.phrase));
  if (clash) fail(path, `That phrase is too close to ${clash.name}'s; pick another`);
  const email = str(f, 'email');
  await customers.insertOne({
    _id: newId(),
    shopId,
    name,
    phrase,
    creditLimit: optionalNumber(f, 'creditLimit', path),
    balance: 0,
    language: language(str(f, 'language')).code,
    ...(email ? { email: normalizeEmail(email) } : {}),
    createdAt: now(),
  });
  revalidatePath(`/shops/${shopId}`);
}

export async function updateCustomerCredit(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  await (await cols()).customers.updateOne({ _id: str(f, 'customerId'), shopId }, { $set: { creditLimit: optionalNumber(f, 'creditLimit', path) } });
  revalidatePath(`/shops/${shopId}`);
}

export async function updateCustomerLanguage(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  await (await cols()).customers.updateOne({ _id: str(f, 'customerId'), shopId }, { $set: { language: language(str(f, 'language')).code } });
  revalidatePath(`/shops/${shopId}`);
}

const PHRASE_A = ['blue', 'green', 'golden', 'silver', 'orange', 'purple', 'red', 'white', 'yellow', 'pink'];
const PHRASE_B = ['mango', 'parrot', 'lotus', 'kite', 'coconut', 'peacock', 'tiffin', 'rickshaw', 'banyan', 'jasmine'];

/**
 * Testing helper on /call: registers the logged-in persona as a customer of
 * the shop with a random two-word phrase (no credit). In real use the
 * shopkeeper adds customers on the shop page.
 */
export async function registerAtShop(f: FormData) {
  const user = await requireUser();
  const shopId = str(f, 'shopId');
  if (!isId(shopId)) return;
  const path = `/call?shop=${shopId}`;
  const { customers, shops } = await cols();
  if (!(await shops.findOne({ _id: shopId }))) fail('/call', 'Shop not found');
  if (await customers.findOne({ shopId, email: user.email })) redirect(path);
  const taken = (await customers.find({ shopId })).map((c) => c.phrase);
  let phrase = '';
  for (let i = 0; i < 50 && !phrase; i++) {
    const p = `${PHRASE_A[Math.floor(Math.random() * PHRASE_A.length)]} ${PHRASE_B[Math.floor(Math.random() * PHRASE_B.length)]}`;
    if (!taken.some((t) => phraseMatches(t, p) || phraseMatches(p, t))) phrase = p;
  }
  if (!phrase) fail(path, 'Could not pick a free phrase; ask the shopkeeper to add you');
  await customers.insertOne({
    _id: newId(),
    shopId,
    name: user.name.replace(/\s*\(.*\)\s*$/, ''),
    phrase,
    creditLimit: null,
    balance: 0,
    language: 'en',
    email: user.email,
    createdAt: now(),
  });
  redirect(path);
}

/** Customer paid some of what they owe. */
export async function recordPayment(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  const amount = optionalNumber(f, 'amount', path);
  if (!amount) fail(path, 'Enter the amount received');
  const { customers } = await cols();
  const c = await customers.findOne({ _id: str(f, 'customerId'), shopId });
  if (!c) return;
  await customers.updateOne({ _id: c._id }, { $set: { balance: Math.max(0, c.balance - amount) } });
  revalidatePath(`/shops/${shopId}`);
}

export async function removeCustomer(f: FormData) {
  const shopId = str(f, 'shopId');
  await requireShopAdmin(shopId);
  const path = shopPath(f, shopId);
  const { customers } = await cols();
  const c = await customers.findOne({ _id: str(f, 'customerId'), shopId });
  if (!c) return;
  if (c.balance > 0) fail(path, `${c.name} still owes ₹${c.balance}; record the payment first`);
  await customers.deleteOne({ _id: c._id });
  revalidatePath(`/shops/${shopId}`);
}

/** /admin/phone: save phone-line audio settings; the chip picks them up within ~20 s or at the next call. */
export async function savePhoneSettings(f: FormData) {
  await requireSuperAdmin();
  const tune: Record<string, number> = {};
  for (const field of TUNE_FIELDS) {
    if (field.bits) tune[field.key] = f.getAll(field.key).reduce<number>((m, v) => m | Number(v), 0);
    else if (field.bool) tune[field.key] = f.get(field.key) ? 1 : 0;
    else if (f.get(field.key) !== null && f.get(field.key) !== '') tune[field.key] = Number(f.get(field.key));
  }
  if (f.get('reset')) for (const field of TUNE_FIELDS) tune[field.key] = field.def;
  await saveDeviceSettings({ tune, language: String(f.get('language') ?? '') }, 'website');
  revalidatePath('/admin/phone');
  redirect('/admin/phone?saved=1');
}
