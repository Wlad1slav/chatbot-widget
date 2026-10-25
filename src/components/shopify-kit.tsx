import { Check, ChevronLeft, ChevronRight, ShoppingBag } from 'lucide-react';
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

type AddState = 'idle' | 'busy' | 'added';

export default function ShopifyKit({ handles }: { handles: string[] }) {
    const [products, setProducts] = useState<KitProduct[]>([]);
    const [currency, setCurrency] = useState('');
    const [unavailableCount, setUnavailableCount] = useState(0);
    const [selected, setSelected] = useState<Record<string, number>>({});
    const [error, setError] = useState('');
    const [itemErrors, setItemErrors] = useState<Record<string, string>>({});
    const [itemStates, setItemStates] = useState<Record<string, AddState>>({});
    const [loading, setLoading] = useState(true);
    const [bundleState, setBundleState] = useState<AddState>('idle');
    const inFlight = useRef(new Set<string>());
    const carouselRef = useRef<HTMLDivElement>(null);
    const handlesKey = handles.join(',');

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        loadKit(handlesKey.split(','), controller.signal).then(({ products, currency, unavailableCount }) => {
            setProducts(products);
            setCurrency(currency);
            setUnavailableCount(unavailableCount);
            setSelected(Object.fromEntries(products.map(product => [product.handle, product.variants.find(variant => variant.available)!.id])));
            setItemStates({});
            setItemErrors({});
            setBundleState('idle');
            setError('');
        }).catch(error => {
            if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'These products could not be loaded.');
        }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [handlesKey]);

    const variants = products.map(product => product.variants.find(variant => variant.id === selected[product.handle]));
    const ready = products.length > 0 && variants.every(variant => variant?.available);
    const isAnyItemBusy = Object.values(itemStates).some(state => state === 'busy');
    const money = (cents: number) => new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol'
    }).format(cents / 100);

    const replaceProducts = (freshProducts: KitProduct[]) => {
        setProducts(freshProducts);
        setSelected(previous => Object.fromEntries(freshProducts.map(product => {
            const previousVariant = product.variants.find(variant => variant.id === previous[product.handle] && variant.available);
            return [product.handle, previousVariant?.id ?? product.variants.find(variant => variant.available)!.id];
        })));
    };

    const addOne = async (handle: string) => {
        if (inFlight.current.has(handle) || inFlight.current.has('bundle')) return;
        const selectedId = selected[handle];
        if (!selectedId) return;

        inFlight.current.add(handle);
        setItemStates(previous => ({ ...previous, [handle]: 'busy' }));
        setItemErrors(previous => ({ ...previous, [handle]: '' }));

        let mutationStarted = false;
        try {
            const fresh = await loadKit([handle]);
            const product = fresh.products[0];
            const variant = product?.variants.find(candidate => candidate.id === selectedId);
            if (!product || !variant?.available) {
                if (product) replaceProducts(products.map(current => current.handle === handle ? product : current));
                throw new Error('That option is no longer available. Please choose another one.');
            }

            const previousVariant = products.find(current => current.handle === handle)?.variants.find(candidate => candidate.id === selectedId);
            if (fresh.currency !== currency || previousVariant?.price !== variant.price) {
                setCurrency(fresh.currency);
                replaceProducts(products.map(current => current.handle === handle ? product : current));
                throw new Error('The price changed. Please review it and add the item again.');
            }

            await addKitToCart([{ id: variant.id, quantity: 1 }], () => { mutationStarted = true; });
            setItemStates(previous => ({ ...previous, [handle]: 'added' }));
            window.setTimeout(() => setItemStates(previous => ({ ...previous, [handle]: 'idle' })), 2400);
        } catch (caughtError) {
            setItemStates(previous => ({ ...previous, [handle]: 'idle' }));
            setItemErrors(previous => ({
                ...previous,
                [handle]: mutationStarted
                    ? 'Your cart may have changed. Please review it before trying again.'
                    : caughtError instanceof Error ? caughtError.message : 'This item could not be added.'
            }));
        } finally {
            inFlight.current.delete(handle);
        }
    };

    const addAll = async () => {
        if (inFlight.current.size > 0 || !ready) return;
        inFlight.current.add('bundle');
        setBundleState('busy');
        setError('');
        let mutationStarted = false;

        try {
            const fresh = await loadKit(handles);
            const choices = fresh.products.map(product => product.variants.find(variant => variant.id === selected[product.handle]));
            setCurrency(fresh.currency);
            setUnavailableCount(fresh.unavailableCount);

            if (fresh.products.map(product => product.handle).join(',') !== products.map(product => product.handle).join(',')) {
                replaceProducts(fresh.products);
                throw new Error('Availability changed. Please review the updated selection.');
            }
            if (choices.some(variant => !variant?.available)) {
                replaceProducts(fresh.products);
                throw new Error('A selected option is no longer available. Please choose another one.');
            }
            if (fresh.currency !== currency || choices.some((variant, index) => variant?.price !== variants[index]?.price)) {
                replaceProducts(fresh.products);
                throw new Error('Prices changed. Please review the updated total and add again.');
            }

            await addKitToCart(choices.map(variant => ({ id: variant!.id, quantity: 1 })), () => { mutationStarted = true; });
            setBundleState('added');
            window.setTimeout(() => setBundleState('idle'), 2400);
        } catch (caughtError) {
            setBundleState('idle');
            setError(mutationStarted
                ? 'Your cart may have changed. Please review it before trying again.'
                : caughtError instanceof Error ? caughtError.message : 'These products could not be added.');
        } finally {
            inFlight.current.delete('bundle');
        }
    };

    const scrollCarousel = (direction: -1 | 1) => {
        carouselRef.current?.scrollBy({ left: direction * Math.max(180, carouselRef.current.clientWidth * 0.72), behavior: 'smooth' });
    };

    return <section className="ai-chatbot__kit" aria-label="Recommended products" aria-busy={loading || bundleState === 'busy'}>
        <div className="ai-chatbot__kit-header">
            <div>
                <span className="ai-chatbot__kit-eyebrow">Picked for you</span>
                <strong>{products.length > 1 ? 'Your product selection' : 'Recommended product'}</strong>
            </div>
            {!loading && products.length > 1 && <div className="ai-chatbot__carousel-controls" aria-label="Product carousel controls">
                <button type="button" onClick={() => scrollCarousel(-1)} aria-label="Previous products"><ChevronLeft aria-hidden="true" /></button>
                <button type="button" onClick={() => scrollCarousel(1)} aria-label="Next products"><ChevronRight aria-hidden="true" /></button>
            </div>}
        </div>

        {loading && <div className="ai-chatbot__kit-loading" role="status">
            <span />
            <span />
            <span />
            Checking current products…
        </div>}

        {!loading && unavailableCount > 0 && <p className="ai-chatbot__kit-warning" role="status">
            {unavailableCount === 1 ? 'One unavailable product was removed.' : `${unavailableCount} unavailable products were removed.`}
        </p>}

        {!loading && products.length > 0 && <div className="ai-chatbot__carousel" ref={carouselRef} role="list">
            {products.map((product, index) => {
                const variant = variants[index];
                const addState = itemStates[product.handle] ?? 'idle';
                const productImage = variant?.image ?? product.image;
                return <article className="ai-chatbot__product-card" key={product.handle} role="listitem">
                    <a className="ai-chatbot__product-image-link" href={`${shopifyRoot()}products/${product.handle}`} aria-label={`View ${product.title}`}>
                        {productImage
                            ? <img className="ai-chatbot__product-image" src={productImage} alt={product.title} loading="lazy" />
                            : <span className="ai-chatbot__product-image-placeholder"><ShoppingBag aria-hidden="true" /></span>}
                    </a>
                    <div className="ai-chatbot__product-card-body">
                        <a className="ai-chatbot__product-title" href={`${shopifyRoot()}products/${product.handle}`}>{product.title}</a>
                        <span className="ai-chatbot__product-price">{variant && money(variant.price)}</span>

                        {product.variants.length === 1
                            ? null
                            : product.options.length > 0 && variant
                            ? <div className="ai-chatbot__product-options">
                                {product.options.map((option, optionIndex) => <label key={`${product.handle}-${option.name}`}>
                                    <span>{option.name}</span>
                                    <select
                                        aria-label={`${product.title} ${option.name}`}
                                        value={variant.options[optionIndex]}
                                        disabled={addState === 'busy' || bundleState === 'busy'}
                                        onChange={event => {
                                            const nextVariant = findVariantForOption(product, variant, optionIndex, event.target.value);
                                            if (nextVariant) setSelected(previous => ({ ...previous, [product.handle]: nextVariant.id }));
                                        }}
                                    >
                                        {option.values.map(value => <option key={value} value={value} disabled={!isOptionValueAvailable(product, optionIndex, value)}>
                                            {value}
                                        </option>)}
                                    </select>
                                </label>)}
                            </div>
                            : <label className="ai-chatbot__product-variant">
                                <span>Option</span>
                                <select
                                    aria-label={`${product.title} option`}
                                    value={selected[product.handle]}
                                    disabled={addState === 'busy' || bundleState === 'busy'}
                                    onChange={event => setSelected(previous => ({ ...previous, [product.handle]: Number(event.target.value) }))}
                                >
                                    {product.variants.map(candidate => <option key={candidate.id} value={candidate.id} disabled={!candidate.available}>
                                        {candidate.title}{!candidate.available ? ' (sold out)' : ''}
                                    </option>)}
                                </select>
                            </label>}

                        <button
                            type="button"
                            className={`ai-chatbot__product-add ${addState === 'added' ? 'ai-chatbot__product-add--added' : ''}`}
                            disabled={!variant?.available || addState === 'busy' || bundleState === 'busy'}
                            onClick={() => addOne(product.handle)}
                        >
                            {addState === 'added' ? <Check aria-hidden="true" /> : <ShoppingBag aria-hidden="true" />}
                            {addState === 'busy' ? 'Adding…' : addState === 'added' ? 'Added to cart' : 'Add to cart'}
                        </button>
                        {itemErrors[product.handle] && <p className="ai-chatbot__product-error" role="alert">{itemErrors[product.handle]}</p>}
                    </div>
                </article>;
            })}
        </div>}

        {!loading && currency && products.length > 1 && <div className="ai-chatbot__bundle-summary">
            <div className="ai-chatbot__bundle-copy">
                <span>{products.length} products</span>
                <strong>{money(variants.reduce((sum, variant) => sum + (variant?.price ?? 0), 0))} <small>{currency}</small></strong>
            </div>
            <button type="button" className={`ai-chatbot__bundle-add ${bundleState === 'added' ? 'ai-chatbot__bundle-add--added' : ''}`} disabled={!ready || bundleState === 'busy' || isAnyItemBusy} onClick={addAll}>
                {bundleState === 'added' ? <Check aria-hidden="true" /> : <ShoppingBag aria-hidden="true" />}
                {bundleState === 'busy' ? 'Adding selection…' : bundleState === 'added' ? 'Selection added' : 'Add all to cart'}
            </button>
            <span className="ai-chatbot__kit-note">Shipping, taxes and eligible discounts are calculated at checkout.</span>
        </div>}

        {error && <p className="ai-chatbot__kit-error" role="alert">{error}</p>}
        {!loading && products.length === 0 && <div className="ai-chatbot__kit-empty">
            <p>No suggested products are currently available.</p>
            <a href={shopifyRoot()}>Continue shopping</a>
        </div>}
    </section>;
}
