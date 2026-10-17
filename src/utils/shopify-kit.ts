export type ShopifyCartConfig = { storeDomain: string };
export type KitVariant = { id: number; title: string; price: number; available: boolean };
export type KitProduct = { title: string; handle: string; variants: KitVariant[] };
export type KitItem = { id: number; quantity: number };
type Cart = { currency: string; items: { variant_id: number; quantity: number }[] };

// Only an explicitly enabled store can turn a bot link into a cart action.
export function parseKitLink(href: string, storeDomain: string): string[] | null {
    try {
        const url = new URL(href);
        if (url.protocol !== 'https:' || url.host !== storeDomain.toLowerCase() || url.username || url.password || url.pathname !== '/' || url.search) return null;
        if (!url.hash.startsWith('#chatbot-kit=')) return null;
        const handles = url.hash.slice('#chatbot-kit='.length).split(',');
        if (handles.length < 1 || handles.length > 5 || new Set(handles).size !== handles.length) return null;
        return handles.every(handle => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) && handle.length <= 160) ? handles : null;
    } catch {
        return null;
    }
}

export function shopifyRoot(): string {
    const root = (window as Window & { Shopify?: { routes?: { root?: string } } }).Shopify?.routes?.root;
    // Never send the shopper's cart to a host supplied by model output.
    return root && /^\/(?:[a-zA-Z0-9-]+\/)*$/.test(root) ? root : '/';
}

async function readJson(path: string, signal?: AbortSignal) {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal });
    if (!response.ok) throw new Error('The store could not load this kit. Please try again later.');
    return response.json();
}

export type LoadedKit = { products: KitProduct[]; currency: string; unavailableCount: number };

export async function loadKit(handles: string[], signal?: AbortSignal): Promise<LoadedKit> {
    const root = shopifyRoot();
    const cart = await readJson(`${root}cart.js`, signal);
    if (typeof cart.currency !== 'string' || !/^[A-Z]{3}$/.test(cart.currency)) throw new Error('The store currency could not be verified.');
    const responses = await Promise.allSettled(handles.map(handle => readJson(`${root}products/${handle}.js`, signal)));
    const products: KitProduct[] = [];
    let unavailableCount = 0;
    for (const [index, response] of responses.entries()) {
        if (response.status === 'rejected') {
            unavailableCount++;
            continue;
        }
        const product = response.value;
        const valid = product.handle === handles[index] && typeof product.title === 'string' && Array.isArray(product.variants) && product.variants.length &&
            product.variants.every((v: KitVariant) => Number.isSafeInteger(v.id) && v.id > 0 && Number.isSafeInteger(v.price) && v.price >= 0 && typeof v.available === 'boolean' && typeof v.title === 'string');
        if (!valid || !product.variants.some((variant: KitVariant) => variant.available)) {
            unavailableCount++;
            continue;
        }
        products.push(product as KitProduct);
    }
    return { products, currency: cart.currency, unavailableCount };
}

const variantQuantity = (cart: Cart, id: number) => cart.items.filter(item => item.variant_id === id).reduce((sum, item) => sum + item.quantity, 0);

export async function addKitToCart(items: KitItem[], beforeMutation: () => void): Promise<void> {
    if (!items.length || items.length > 5 || new Set(items.map(item => item.id)).size !== items.length ||
        !items.every(item => Number.isSafeInteger(item.id) && item.id > 0 && item.quantity === 1)) throw new Error('Please choose a valid kit.');
    const root = shopifyRoot();
    const before: Cart = await readJson(`${root}cart.js`);
    if (!Array.isArray(before.items)) throw new Error('Your cart could not be checked. Please open your cart.');
    beforeMutation();
    // A single request adds the selected variants and preserves existing cart items.
    const response = await fetch(`${root}cart/add.js`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items })
    });
    if (!response.ok) throw new Error('The store could not add the complete kit. Please review your cart before trying again.');
    const after: Cart = await readJson(`${root}cart.js`);
    if (!Array.isArray(after.items) || !items.every(item => variantQuantity(after, item.id) >= variantQuantity(before, item.id) + item.quantity)) {
        throw new Error('We could not confirm the complete kit. Please review your cart before continuing.');
    }
}
