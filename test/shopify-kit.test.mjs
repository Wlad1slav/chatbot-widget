import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKitLink, addKitToCart, loadKit } from '../src/utils/shopify-kit.ts';

test('only valid kit links on the configured store become actions', () => {
    assert.deepEqual(parseKitLink('https://shop.example/#chatbot-kit=portable-bidet,prayer-mat', 'shop.example'), ['portable-bidet', 'prayer-mat']);
    for (const url of ['https://evil.test/#chatbot-kit=a', 'javascript:alert(1)', 'https://shop.example.evil.test/#chatbot-kit=a', 'https://user@shop.example/#chatbot-kit=a', 'https://shop.example/#chatbot-kit=../cart', 'https://shop.example/#chatbot-kit=a,a', 'https://shop.example/?x=1#chatbot-kit=a', 'https://shop.example/#chatbot-kit=a,b,c,d,e,f']) {
        assert.equal(parseKitLink(url, 'shop.example'), null, url);
    }
});

test('loads Shopify option dimensions and product imagery for in-chat selection', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.window = { Shopify: { routes: { root: '/en/' } } };
    globalThis.fetch = async url => {
        if (url === '/en/cart.js') return { ok: true, json: async () => ({ currency: 'USD', items: [] }) };
        return {
            ok: true,
            json: async () => ({
                handle: 'trek-socks',
                title: 'Trek Socks',
                featured_image: '//cdn.example.test/socks.jpg',
                options: [{ name: 'Size', position: 1, values: ['M', 'L'] }, { name: 'Color', position: 2, values: ['Green', 'Black'] }],
                variants: [
                    { id: 11, title: 'M / Green', price: 1900, available: true, options: ['M', 'Green'] },
                    { id: 12, title: 'L / Black', price: 2000, available: true, options: ['L', 'Black'] }
                ]
            })
        };
    };
    try {
        const kit = await loadKit(['trek-socks']);
        assert.equal(kit.currency, 'USD');
        assert.equal(kit.products[0].image, '//cdn.example.test/socks.jpg');
        assert.deepEqual(kit.products[0].options, [
            { name: 'Size', position: 1, values: ['M', 'L'] },
            { name: 'Color', position: 2, values: ['Green', 'Black'] }
        ]);
        assert.deepEqual(kit.products[0].variants[1].options, ['L', 'Black']);
    } finally { globalThis.fetch = originalFetch; delete globalThis.window; }
});

test('adds all variants in one locale-aware request and verifies increments', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.window = { Shopify: { routes: { root: '/en/' } } };
    const calls = [];
    let cartReads = 0;
    let started = false;
    globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith('cart/add.js')) return { ok: true };
        const quantity = ++cartReads === 1 ? 2 : 3;
        return { ok: true, json: async () => ({ items: [{ variant_id: 11, quantity }, { variant_id: 22, quantity: cartReads === 1 ? 0 : 1 }, { variant_id: 99, quantity: 4 }] }) };
    };
    try {
        await addKitToCart([{ id: 11, quantity: 1 }, { id: 22, quantity: 1 }], () => { started = true; });
        assert.ok(started);
        assert.deepEqual(calls.map(c => c.url), ['/en/cart.js', '/en/cart/add.js', '/en/cart.js']);
        assert.deepEqual(JSON.parse(calls[1].options.body), { items: [{ id: 11, quantity: 1 }, { id: 22, quantity: 1 }] });
    } finally { globalThis.fetch = originalFetch; delete globalThis.window; }
});

test('does not report success when the cart cannot confirm every added item', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.window = {};
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ items: [] }) });
    try { await assert.rejects(addKitToCart([{ id: 11, quantity: 1 }], () => {}), /could not confirm/); }
    finally { globalThis.fetch = originalFetch; delete globalThis.window; }
});
