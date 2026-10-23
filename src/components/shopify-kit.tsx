import { useEffect, useRef, useState } from 'react';
import { addKitToCart, loadKit, shopifyRoot, type KitProduct, type KitVariant } from '../utils/shopify-kit';

const findVariantForOption = (
    product: KitProduct,
    currentVariant: KitVariant,
    optionIndex: number,
    value: string
): KitVariant | undefined => {
    const desiredOptions = currentVariant.options.map((option, index) => index === optionIndex ? value : option);
    return product.variants.find(variant => variant.available && variant.options.every((option, index) => option === desiredOptions[index]))
        ?? product.variants.find(variant => variant.available && variant.options[optionIndex] === value);
};

const isOptionValueAvailable = (
    product: KitProduct,
    optionIndex: number,
    value: string
) => product.variants.some(variant => variant.available && variant.options[optionIndex] === value);

export default function ShopifyKit({
    handles,
    context = 'recommendation'
}: {
    handles: string[];
    context?: 'recommendation' | 'current-product';
}) {
    const [products, setProducts] = useState<KitProduct[]>([]);
    const [currency, setCurrency] = useState('');
    const [unavailableCount, setUnavailableCount] = useState(0);
    const [selected, setSelected] = useState<Record<string, number>>({});
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [attempted, setAttempted] = useState(false);
    const inFlight = useRef(false);
    const handlesKey = handles.join(',');

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        loadKit(handlesKey.split(','), controller.signal).then(({ products, currency, unavailableCount }) => {
            setProducts(products);
            setCurrency(currency);
            setUnavailableCount(unavailableCount);
            setSelected(Object.fromEntries(products.map(p => [p.handle, p.variants.find(v => v.available)!.id])));
            setError('');
        }).catch(error => {
            if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'This kit could not be loaded.');
        }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [handlesKey]);

    const variants = products.map(p => p.variants.find(v => v.id === selected[p.handle]));
    const ready = products.length > 0 && variants.every(v => v?.available);
    const money = (cents: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(cents / 100);

    const checkout = async () => {
        if (inFlight.current || attempted || !ready) return;
        inFlight.current = true;
        setBusy(true);
        setError('');
        let mutationStarted = false;
        try {
            const fresh = await loadKit(handles);
            const choices = fresh.products.map(p => p.variants.find(v => v.id === selected[p.handle]));
            setProducts(fresh.products);
            setCurrency(fresh.currency);
            setUnavailableCount(fresh.unavailableCount);
            if (fresh.products.map(product => product.handle).join(',') !== products.map(product => product.handle).join(',')) {
                setSelected(Object.fromEntries(fresh.products.map(p => [p.handle, p.variants.find(v => v.available)!.id])));
                throw new Error('Availability has changed. Please review the updated kit and click again.');
            }
            if (choices.some(v => !v?.available)) throw new Error('A selected option is no longer available. Please choose another option.');
            if (fresh.currency !== currency || choices.some((v, i) => v?.price !== variants[i]?.price)) throw new Error('Prices have changed. Please review the updated subtotal and click again.');
            await addKitToCart(choices.map(v => ({ id: v!.id, quantity: 1 })), () => {
                mutationStarted = true;
                setAttempted(true);
            });
            window.location.assign(`${shopifyRoot()}checkout`);
        } catch (error) {
            setError(mutationStarted
                ? 'We could not confirm the complete kit. Your cart may have changed. Please review it before continuing.'
                : error instanceof Error ? error.message : 'This kit could not be added.');
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    };

    const cardTitle = context === 'current-product'
        ? 'Choose your option'
        : products.length === 1 ? 'Recommended item' : 'Your selection';

    return <section
        className={`ai-chatbot__kit ${context === 'current-product' ? 'ai-chatbot__kit--current-product' : ''}`}
        aria-label={context === 'current-product' ? 'Current product purchase options' : 'Recommended products'}
        aria-busy={loading || busy}
    >
        <strong>{cardTitle}{context !== 'current-product' && !loading ? `: ${products.length} ${products.length === 1 ? 'item' : 'items'}` : ''}</strong>
        {loading && <p role="status">Checking current prices and availability…</p>}
        {!loading && unavailableCount > 0 && <p className="ai-chatbot__kit-warning" role="status">
            {unavailableCount === 1 ? 'One suggested product is currently unavailable and was removed.' : `${unavailableCount} suggested products are currently unavailable and were removed.`}
        </p>}
        {!loading && products.map((product, index) => <div className={`ai-chatbot__kit-product ${product.image ? 'ai-chatbot__kit-product--with-image' : ''}`} key={product.handle}>
            {product.image && <img className="ai-chatbot__kit-image" src={product.image} alt="" loading="lazy" />}
            <div className="ai-chatbot__kit-product-details">
                <div className="ai-chatbot__kit-product-heading">
                    <a className="ai-chatbot__kit-product-title" href={`${shopifyRoot()}products/${product.handle}`}>{product.title}</a>
                    <span className="ai-chatbot__kit-price">{variants[index] && money(variants[index]!.price)}</span>
                </div>
                {product.options.length > 0 && variants[index]
                    ? <div className="ai-chatbot__kit-options">
                        {product.options.map((option, optionIndex) => <label key={`${product.handle}-${option.name}`}>
                            <span>{option.name}</span>
                            <select
                                aria-label={`${product.title} ${option.name}`}
                                value={variants[index]!.options[optionIndex]}
                                disabled={busy || attempted}
                                onChange={event => {
                                    const nextVariant = findVariantForOption(product, variants[index]!, optionIndex, event.target.value);
                                    if (nextVariant) setSelected(prev => ({ ...prev, [product.handle]: nextVariant.id }));
                                }}
                            >
                                {option.values.map(value => <option
                                    key={value}
                                    value={value}
                                    disabled={!isOptionValueAvailable(product, optionIndex, value)}
                                >{value}</option>)}
                            </select>
                        </label>)}
                    </div>
                    : <label className="ai-chatbot__kit-variant">
                        <span>Option</span>
                        <select aria-label={`${product.title} option`} value={selected[product.handle]} disabled={busy || attempted}
                            onChange={event => setSelected(prev => ({ ...prev, [product.handle]: Number(event.target.value) }))}>
                            {product.variants.map(variant => <option key={variant.id} value={variant.id} disabled={!variant.available}>
                                {variant.title}{!variant.available ? ' (sold out)' : ''}
                            </option>)}
                        </select>
                    </label>}
            </div>
        </div>)}
        {!loading && currency && products.length > 0 && <>
            <p><strong>Subtotal: {money(variants.reduce((sum, variant) => sum + (variant?.price ?? 0), 0))} {currency}</strong></p>
            <p className="ai-chatbot__kit-note">Shipping, taxes and any eligible discounts are calculated at checkout.</p>
            <button type="button" className="ai-chatbot__kit-checkout" disabled={!ready || busy || attempted} onClick={checkout}>
                {busy ? 'Preparing your checkout…' : attempted ? 'Review your cart to continue' : products.length === 1 ? 'Add item & checkout' : 'Add selection & checkout'}
            </button>
        </>}
        {error && <p role="alert">{error}</p>}
        {!loading && products.length === 0 && <p>No suggested products are currently available.</p>}
        {!loading && (!ready || error) && <a href={products.length ? `${shopifyRoot()}cart` : shopifyRoot()}>{products.length ? 'Review your cart' : 'Continue shopping'}</a>}
    </section>;
}
