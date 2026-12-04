import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const widget = readFileSync(new URL('../../dist/chatbot-widget.iife.js', import.meta.url), 'utf8');
const handles = ['travel-bottle', 'travel-towel', 'travel-mat'];
const defaultTitleHandle = 'travel-bundle';
const products = [
    { handle: handles[0], title: 'Travel Bottle', featured_image: '//cdn.shop.example/bottle.jpg', options: [{ name: 'Color', values: ['Ivory', 'Black'] }], variants: [{ id: 101, title: 'Ivory', price: 1999, available: true, options: ['Ivory'] }, { id: 102, title: 'Black', price: 1999, available: true, options: ['Black'] }] },
    { handle: handles[1], title: 'Travel Towel', featured_image: '//cdn.shop.example/towel.jpg', options: [{ name: 'Color', values: ['Blue', 'Black'] }], variants: [{ id: 201, title: 'Blue', price: 1499, available: true, options: ['Blue'] }, { id: 202, title: 'Black', price: 1499, available: false, options: ['Black'] }] },
    { handle: handles[2], title: 'Travel Mat', featured_image: '//cdn.shop.example/mat.jpg', options: [{ name: 'Color', values: ['Green', 'Black'] }], variants: [{ id: 301, title: 'Green', price: 1199, available: true, options: ['Green'] }, { id: 302, title: 'Black', price: 1199, available: true, options: ['Black'] }] },
    { handle: defaultTitleHandle, title: 'ABDEEZ Travel Bundle', featured_image: '//cdn.shop.example/bundle.jpg', options: [{ name: 'Title', values: ['Default Title'] }], variants: [{ id: 401, title: 'Default Title', price: 6395, available: true, options: ['Default Title'] }] }
];

async function setup(page, { failAdd = false, changePrice = false, soldOutProduct = false, sender = 'OUTPUT', cartEnabled = true, useDefaultLauncher = false, proactive = false, hideOnMobile = false, productPage = false, currentProductMarker = false, singleDefaultProduct = false, open = true } = {}) {
    const state = { chatRequests: [], resetRequests: [], additions: [], checkout: false, cart: [{ variant_id: 999, quantity: 2 }, { variant_id: 101, quantity: 1 }] };
    const reads = {};
    const pagePath = productPage ? '/products/travel-bottle' : '/';
    await page.route('http://shop.example/**', async route => {
        const url = new URL(route.request().url());
        const json = data => route.fulfill({ json: data });
        if (url.pathname === pagePath) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="background:#f4f2eb;font-family:Arial;padding:40px"><h1>Shopify kit test</h1><p>Isolated test storefront. Products and cart responses are fixtures; no order is placed.</p><button id="open-chat">Open shopping assistant</button><div id="chatbot"></div><script src="/widget.js"></script><script>window.Shopify={routes:{root:'/en/'}};ChatbotWidget.mountChatbotWidget('#chatbot',{apiBaseUrl:'/api/chat/1',title:'Shopping assistant',${useDefaultLauncher ? "position:{mode:'preset',preset:'bottom-center'},launcherImageUrl:'https://cdn.shop.example/logo.png',launcherLabel:'Ask DEENIN',launcherPulse:true," : "openTriggerId:'open-chat',"}${proactive ? `proactiveEngagement:{enabled:true,hideOnMobile:${hideOnMobile},delayMs:1000,highIntentDelayMs:1000,productDelayMs:1000,cooldownMs:0,maxPromptsPerSession:2,messages:['Need the right DEENIN setup? I can build a prayer, wudhu, or travel kit for you.','Let me build your kit.'],highIntentMessages:['Still deciding? I can help you choose.'],productMessages:['Questions about Travel Bottle?']},` : ''}${cartEnabled ? "shopifyCart:{storeDomain:'shop.example'}," : ''}${productPage ? "storefrontContext:{pageType:'product',pageUrl:'http://shop.example/products/travel-bottle',pageTitle:'Travel Bottle',product:{id:101,handle:'travel-bottle',title:'Travel Bottle',description:'Compact bottle for travel.',options:[{name:'Color',values:['Ivory','Black']}],variants:[{id:101,title:'Ivory',available:true}],selectedOrFirstAvailableVariant:{id:101,title:'Ivory',available:true}}}," : ''}theme:{preset:'boring',tokens:{headerLogoBorder:'3px solid #fff'}}});</script></body></html>` });
        if (url.pathname === '/widget.js') return route.fulfill({ contentType: 'application/javascript; charset=utf-8', body: widget });
        if (url.pathname === '/api/chat/1' && route.request().method() === 'POST') {
            state.chatRequests.push(route.request().postDataJSON());
            const sessionUuid = state.resetRequests.length > 0 ? 'new-session' : 'test-session';
            return json({ data: { sessionUuid, output: { text: 'Received your request.' } } });
        }
        if (url.pathname === '/api/chat/1' && route.request().method() === 'DELETE') {
            state.resetRequests.push(route.request().postDataJSON());
            return json({ data: { cleared: true } });
        }
        if (url.pathname === '/api/chat/1') return json({ data: { sessionUuid: 'test-session', messages: [{ id: 1, type: sender, text: `A compact travel kit. Choose your options below.\n\n[View recommended products](https://shop.example/#chatbot-kit=${singleDefaultProduct ? defaultTitleHandle : currentProductMarker ? handles[0] : handles.join(',')})` }] } });
        if (url.pathname === '/en/cart.js') return json({ currency: 'USD', items: state.cart });
        if (url.pathname === '/en/cart/add.js') {
            const body = route.request().postDataJSON();
            state.additions.push(body);
            if (failAdd) return route.fulfill({ status: 422, json: { description: 'Sold out' } });
            for (const item of body.items) {
                const existing = state.cart.find(value => value.variant_id === item.id);
                if (existing) existing.quantity += item.quantity;
                else state.cart.push({ variant_id: item.id, quantity: item.quantity });
            }
            return json({ items: body.items });
        }
        if (url.pathname === '/en/checkout') { state.checkout = true; return route.fulfill({ body: '<h1>Test checkout reached</h1>' }); }
        const handle = url.pathname.match(/^\/en\/products\/(.+)\.js$/)?.[1];
        if (handle) {
            reads[handle] = (reads[handle] ?? 0) + 1;
            const product = structuredClone(products.find(candidate => candidate.handle === handle));
            if (soldOutProduct && handle === handles[0]) product.variants.forEach(variant => { variant.available = false; });
            if (changePrice && handle === handles[0] && reads[handle] > 1) product.variants[0].price += 100;
            return json(product);
        }
        return route.fulfill({ status: 404, body: 'Unknown fixture route' });
    });
    await page.goto(`http://shop.example${pagePath}`);
    if (open) {
        await page.getByRole('button', { name: useDefaultLauncher ? 'Open chat with our assistant' : 'Open shopping assistant' }).click();
    }
    return state;
}

test('a visitor can clear the current session and start a new conversation', async ({ page }) => {
    const state = await setup(page);
    await expect(page.getByText('A compact travel kit. Choose your options below.')).toBeVisible();

    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Start a new conversation' }).click();

    await expect(page.getByText('A compact travel kit. Choose your options below.')).toHaveCount(0);
    expect(state.resetRequests).toEqual([{ sessionUuid: 'test-session' }]);

    await page.getByPlaceholder('Type your message...').fill('Hello again');
    await page.getByPlaceholder('Type your message...').press('Enter');
    await expect(page.getByText('Received your request.')).toBeVisible();
    expect(state.chatRequests).toHaveLength(1);
    expect(state.chatRequests[0].text).toBe('Hello again');
    expect(state.chatRequests[0].sessionUuid).toBeUndefined();
});

test('recommendations render as a product carousel with direct add-to-cart actions', async ({ page }) => {
    const state = await setup(page);
    const carousel = page.getByRole('region', { name: 'Recommended products' });
    await expect(carousel.getByRole('listitem')).toHaveCount(3);
    await expect(carousel.getByRole('button', { name: 'Previous products' })).toBeVisible();
    await expect(carousel.getByRole('button', { name: 'Next products' })).toBeVisible();

    const towel = carousel.getByRole('listitem').filter({ hasText: 'Travel Towel' });
    await expect(towel.getByLabel('Travel Towel Color').locator('option', { hasText: 'Black' })).toHaveJSProperty('disabled', true);
    await towel.getByRole('button', { name: 'Add to cart' }).click();
    await expect(towel.getByRole('button', { name: 'Added to cart' })).toBeVisible();
    expect(state.additions).toEqual([{ items: [{ id: 201, quantity: 1 }] }]);
    expect(state.checkout).toBe(false);
    expect(state.cart.find(item => item.variant_id === 999).quantity).toBe(2);
});

test('a product with only Shopify Default Title hides the dropdown and adds its variant automatically', async ({ page }) => {
    const state = await setup(page, { singleDefaultProduct: true });
    const recommendation = page.getByRole('region', { name: 'Recommended products' });
    await expect(recommendation.getByText('ABDEEZ Travel Bundle')).toBeVisible();
    await expect(recommendation.getByRole('combobox')).toHaveCount(0);
    await expect(recommendation.getByText('Default Title')).toHaveCount(0);
    await recommendation.getByRole('button', { name: 'Add to cart' }).click();
    await expect(recommendation.getByRole('button', { name: 'Added to cart' })).toBeVisible();
    expect(state.additions).toEqual([{ items: [{ id: 401, quantity: 1 }] }]);
});

test('one click adds the full selected bundle without forcing checkout', async ({ page }) => {
    const state = await setup(page);
    await expect(page.locator('.widget-header__logo')).toHaveCSS('border-top-width', '3px');
    await expect(page.getByText('$46.97 USD')).toBeVisible();
    await page.getByLabel('Travel Mat Color').selectOption('Black');
    await page.getByRole('button', { name: 'Add all to cart' }).click();
    await expect(page.getByRole('button', { name: 'Selection added' })).toBeVisible();
    expect(state.additions).toEqual([{ items: [{ id: 101, quantity: 1 }, { id: 201, quantity: 1 }, { id: 302, quantity: 1 }] }]);
    expect(state.cart.find(item => item.variant_id === 999).quantity).toBe(2);
    expect(state.cart.find(item => item.variant_id === 101).quantity).toBe(2);
    expect(state.checkout).toBe(false);
});

test('an inventory error stays in the storefront and explains the next step', async ({ page }) => {
    const state = await setup(page, { failAdd: true });
    await page.getByRole('button', { name: 'Add all to cart' }).click();
    await expect(page.getByRole('alert')).toContainText('Your cart may have changed');
    await expect(page.getByRole('button', { name: 'Add all to cart' })).toBeEnabled();
    expect(state.checkout).toBe(false);
    expect(state.additions).toHaveLength(1);
});

test('fully sold-out products are removed from the carousel', async ({ page }) => {
    await setup(page, { soldOutProduct: true });
    const carousel = page.getByRole('region', { name: 'Recommended products' });
    await expect(carousel.getByRole('listitem')).toHaveCount(2);
    await expect(page.getByText('One unavailable product was removed.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Travel Bottle' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add all to cart' })).toBeEnabled();
});

test('rapid repeated clicks send only one cart mutation', async ({ page }) => {
    const state = await setup(page);
    const button = page.getByRole('button', { name: 'Add all to cart' });
    await expect(button).toBeEnabled();
    await button.evaluate(element => { element.click(); element.click(); });
    await expect(page.getByRole('button', { name: 'Selection added' })).toBeVisible();
    expect(state.additions).toHaveLength(1);
});

test('an item add and full-selection add cannot race into duplicate products', async ({ page }) => {
    const state = await setup(page);
    const region = page.getByRole('region', { name: 'Recommended products' });
    const bottleAdd = region.getByRole('listitem').filter({ hasText: 'Travel Bottle' }).getByRole('button', { name: 'Add to cart' });
    const addAll = region.getByRole('button', { name: 'Add all to cart' });
    await bottleAdd.evaluate(element => element.click());
    await addAll.evaluate(element => element.click());
    await expect(region.getByRole('button', { name: 'Added to cart' })).toBeVisible();
    expect(state.additions).toEqual([{ items: [{ id: 101, quantity: 1 }] }]);
});

test('a changed price requires a second explicit click', async ({ page }) => {
    const state = await setup(page, { changePrice: true });
    await page.getByRole('button', { name: 'Add all to cart' }).click();
    await expect(page.getByRole('alert')).toContainText('Prices changed');
    await expect(page.getByText('$47.97 USD')).toBeVisible();
    expect(state.additions).toHaveLength(0);
    await page.getByRole('button', { name: 'Add all to cart' }).click();
    await expect(page.getByRole('button', { name: 'Selection added' })).toBeVisible();
});

test('user messages cannot create cart action carousels', async ({ page }) => {
    await setup(page, { sender: 'INPUT' });
    await expect(page.getByRole('link', { name: 'View recommended products' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Recommended products' })).toHaveCount(0);
});

test('mobile carousel remains usable and exposes the next product', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setup(page);
    await expect(page.locator('.ai-chatbot-window')).toHaveCSS('opacity', '1');
    const region = page.getByRole('region', { name: 'Recommended products' });
    const regionBox = await region.boundingBox();
    const firstCardBox = await region.getByRole('listitem').first().boundingBox();
    expect(regionBox.width).toBeLessThan(390);
    expect(firstCardBox.width).toBeLessThan(regionBox.width);
    await region.getByRole('button', { name: 'Next products' }).click();
    await expect.poll(() => region.locator('.ai-chatbot__carousel').evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    const addAll = region.getByRole('button', { name: 'Add all to cart' });
    await addAll.scrollIntoViewIfNeeded();
    await expect(addAll).toBeInViewport();
});

test('a proactive notice appears on schedule and persists through unrelated user activity', async ({ page }) => {
    await setup(page, { useDefaultLauncher: true, proactive: true, open: false });
    const launcher = page.getByRole('button', { name: 'Open chat with our assistant' });
    await expect(launcher).toContainText('Ask DEENIN');
    await expect(launcher).toHaveCSS('color', 'rgb(255, 255, 255)');
    const box = await launcher.boundingBox();
    expect(Math.abs((box.x + box.width / 2) - 640)).toBeLessThan(3);
    expect(box.y + box.height).toBeGreaterThan(950);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(600);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(600);
    const notice = page.getByRole('button', { name: /Need the right DEENIN setup/ });
    await expect(notice).toBeVisible({ timeout: 3000 });
    await expect(page.locator('.ai-chatbot-window')).toHaveCSS('opacity', '0');
    await page.keyboard.press('Tab');
    await page.mouse.move(40, 180);
    await expect(notice).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss suggestion' }).click();
    await expect(notice).toHaveCount(0);
    await page.waitForTimeout(1200);
    await expect(notice).toHaveCount(0);
});

test('mobile hiding is optional and responds to viewport changes', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 800 });
    await setup(page, { useDefaultLauncher: true, proactive: true, hideOnMobile: true, open: false });
    const notice = page.locator('.ai-chatbot__proactive-notice');
    await expect(notice).toHaveCount(1, { timeout: 3000 });
    await expect(notice).toBeHidden();
    await page.setViewportSize({ width: 769, height: 800 });
    await expect(notice).toBeVisible();

    await page.setViewportSize({ width: 768, height: 800 });
    await page.evaluate(() => sessionStorage.clear());
    await setup(page, { useDefaultLauncher: true, proactive: true, open: false });
    await expect(page.locator('.ai-chatbot__proactive-notice')).toBeVisible({ timeout: 3000 });
});

test('proactive message collections rotate after the chat is reopened', async ({ page }) => {
    await setup(page, { useDefaultLauncher: true, proactive: true, open: false });
    await page.getByRole('button', { name: /Need the right DEENIN setup/ }).click();
    await expect(page.getByRole('button', { name: 'Close conversation window' })).toBeVisible();
    await page.getByRole('button', { name: 'Close conversation window' }).click();
    await expect(page.getByRole('button', { name: 'Let me build your kit.' })).toBeVisible({ timeout: 3000 });
});

test('a dynamically opened checkout control switches to the high-intent prompt', async ({ page }) => {
    await setup(page, { useDefaultLauncher: true, proactive: true, open: false });
    await page.evaluate(() => {
        const checkout = document.createElement('a');
        checkout.href = '/checkout';
        checkout.textContent = 'Checkout';
        document.body.appendChild(checkout);
    });
    await expect(page.getByRole('button', { name: /Still deciding\?/ })).toBeVisible({ timeout: 3000 });
    await expect(page.locator('.ai-chatbot-window')).toHaveCSS('opacity', '0');
});

test('a product page uses its dedicated proactive message collection', async ({ page }) => {
    await setup(page, { useDefaultLauncher: true, proactive: true, productPage: true, open: false });
    await expect(page.getByRole('button', { name: 'Questions about Travel Bottle?' })).toBeVisible({ timeout: 3000 });
});

test('a product page joins Add to cart to the launcher and keeps the chat free of pinned cards', async ({ page }) => {
    const state = await setup(page, { useDefaultLauncher: true, productPage: true, open: false });
    const productAction = page.getByRole('button', { name: 'Add the current product to cart' });
    await expect(productAction).toHaveText('Add to cart');
    const actionBox = await productAction.boundingBox();
    const launcherBox = await page.getByRole('button', { name: 'Open chat with our assistant' }).boundingBox();
    expect(Math.abs(actionBox.x + actionBox.width - launcherBox.x)).toBeLessThan(2);

    await productAction.click();
    await expect(productAction).toHaveText('Added');
    expect(state.additions).toEqual([{ items: [{ id: 101, quantity: 1 }] }]);

    await page.getByRole('button', { name: 'Open chat with our assistant' }).click();
    await expect(page.getByRole('region', { name: 'Current product purchase options' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Recommended products' })).toHaveCount(0);
    await page.getByPlaceholder('Type your message...').fill('Tell me about this product');
    await page.getByPlaceholder('Type your message...').press('Enter');
    await expect(page.getByText('Received your request.')).toBeVisible();
    expect(state.chatRequests).toHaveLength(1);
    expect(state.chatRequests[0].capabilities.storefrontContext.product.selectedOrFirstAvailableVariant.id).toBe(101);
});

test('the launcher action follows product-page variant changes', async ({ page }) => {
    const state = await setup(page, { useDefaultLauncher: true, productPage: true, currentProductMarker: true, open: false });
    await page.evaluate(() => {
        document.body.dispatchEvent(new CustomEvent('variant:change', { bubbles: true, detail: { variant: { id: 102, available: true } } }));
    });
    await page.getByRole('button', { name: 'Add the current product to cart' }).click();
    await expect(page.getByRole('button', { name: 'Add the current product to cart' })).toHaveText('Added');
    expect(state.additions).toEqual([{ items: [{ id: 102, quantity: 1 }] }]);

    await page.getByRole('button', { name: 'Open chat with our assistant' }).click();
    await expect(page.getByRole('region', { name: 'Recommended products' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'View recommended products' })).toHaveCount(0);
});

for (const cartEnabled of [true, false]) {
    test(`chat request advertises cart support only when enabled (${cartEnabled})`, async ({ page }) => {
        const state = await setup(page, { cartEnabled });
        await page.getByPlaceholder('Type your message...').fill('Build a travel kit');
        await page.getByPlaceholder('Type your message...').press('Enter');
        await expect(page.getByText('Received your request.')).toBeVisible();
        expect(state.chatRequests).toHaveLength(1);
        expect(state.chatRequests[0].capabilities).toEqual(cartEnabled ? { shopifyCart: { storeDomain: 'shop.example' } } : undefined);
    });
}
