export type ShopifyCartConfig = { storeDomain: string };
export type KitProductOption = { name: string; position: number; values: string[] };
export type KitVariant = {
    id: number;
    title: string;
    price: number;
    available: boolean;
    options: string[];
    image?: string;
};
export type KitProduct = {
    title: string;
    handle: string;
    image?: string;
    options: KitProductOption[];
    variants: KitVariant[];
};
export type KitItem = { id: number; quantity: number };
type Cart = { currency: string; items: { variant_id: number; quantity: number }[] };

export function isShopifyProductHandle(value: unknown): value is string {
    return typeof value === 'string' && value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

// Only an explicitly enabled store can turn a bot link into a cart action.
export function parseKitLink(href: string, storeDomain: string): string[] | null {
    try {
        const url = new URL(href);
        if (url.protocol !== 'https:' || url.host !== storeDomain.toLowerCase() || url.username || url.password || url.pathname !== '/' || url.search) return null;
        if (!url.hash.startsWith('#chatbot-kit=')) return null;
        const handles = url.hash.slice('#chatbot-kit='.length).split(',');
        if (handles.length < 1 || handles.length > 5 || new Set(handles).size !== handles.length) return null;
        return handles.every(isShopifyProductHandle) ? handles : null;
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const readImageUrl = (value: unknown): string | undefined => {
    if (typeof value === 'string' && /^(?:https?:)?\/\//.test(value)) return value;
    if (isRecord(value) && typeof value.src === 'string' && /^(?:https?:)?\/\//.test(value.src)) return value.src;
    return undefined;
};

const normalizeProduct = (value: unknown, expectedHandle: string): KitProduct | undefined => {
    if (!isRecord(value) || value.handle !== expectedHandle || typeof value.title !== 'string' || !Array.isArray(value.variants)) return undefined;

    const rawOptions = Array.isArray(value.options) ? value.options : [];
    const optionNames = rawOptions.flatMap((option, index) => {
        if (typeof option === 'string' && option.trim()) return [option.trim()];
        if (isRecord(option) && typeof option.name === 'string' && option.name.trim()) return [option.name.trim()];
        return [`Option ${index + 1}`];
    });

    const variants: KitVariant[] = [];
    for (const rawVariant of value.variants) {
        if (!isRecord(rawVariant) || !Number.isSafeInteger(rawVariant.id) || Number(rawVariant.id) <= 0 ||
            !Number.isSafeInteger(rawVariant.price) || Number(rawVariant.price) < 0 || typeof rawVariant.available !== 'boolean' ||
            typeof rawVariant.title !== 'string') return undefined;

        const explicitOptions = Array.isArray(rawVariant.options)
            ? rawVariant.options.filter((option): option is string => typeof option === 'string')
            : [];
        const positionalOptions = [rawVariant.option1, rawVariant.option2, rawVariant.option3]
            .slice(0, optionNames.length)
            .filter((option): option is string => typeof option === 'string');
        const options = explicitOptions.length === optionNames.length
            ? explicitOptions
            : positionalOptions.length === optionNames.length
                ? positionalOptions
                : [];

        variants.push({
            id: Number(rawVariant.id),
            title: rawVariant.title,
            price: Number(rawVariant.price),
            available: rawVariant.available,
            options,
            image: readImageUrl(rawVariant.featured_image)
        });
    }

    if (!variants.length) return undefined;

    const options: KitProductOption[] = optionNames.flatMap((name, optionIndex) => {
        if (!variants.every(variant => variant.options.length === optionNames.length)) return [];
        const configuredOption = rawOptions[optionIndex];
        const configuredValues = isRecord(configuredOption) && Array.isArray(configuredOption.values)
            ? configuredOption.values.filter((option): option is string => typeof option === 'string')
            : [];
        const values = [...new Set([
            ...configuredValues,
            ...variants.map(variant => variant.options[optionIndex]).filter(Boolean)
        ])];
        return values.length ? [{ name, position: optionIndex + 1, values }] : [];
    });

    const image = readImageUrl(value.featured_image) ??
        (Array.isArray(value.images) ? value.images.map(readImageUrl).find(Boolean) : undefined);

    return { title: value.title, handle: expectedHandle, image, options, variants };
};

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
        const product = normalizeProduct(response.value, handles[index]);
        if (!product || !product.variants.some(variant => variant.available)) {
            unavailableCount++;
            continue;
        }
        products.push(product);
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
    if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { source: 'ai-chatbot-widget', cart: after } }));
        document.dispatchEvent(new CustomEvent('cart:updated', { detail: { source: 'ai-chatbot-widget', cart: after } }));
    }
}
