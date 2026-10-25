import { Check, ShoppingBag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { addKitToCart, loadKit } from '../utils/shopify-kit';

type VariantChangeEvent = CustomEvent<{ variant?: { id?: number; available?: boolean } }>;

export default function CurrentProductAction({
    handle,
    initialVariantId
}: {
    handle: string;
    initialVariantId?: number;
}) {
    const [variantId, setVariantId] = useState(initialVariantId);
    const [available, setAvailable] = useState(true);
    const [state, setState] = useState<'loading' | 'idle' | 'busy' | 'added' | 'error'>('loading');
    const [error, setError] = useState('');
    const inFlight = useRef(false);
    const pageVariantChanged = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        pageVariantChanged.current = false;
        loadKit([handle], controller.signal).then(({ products }) => {
            if (pageVariantChanged.current) return;
            const product = products[0];
            const preferred = product?.variants.find(variant => variant.id === initialVariantId && variant.available);
            const fallback = product?.variants.find(variant => variant.available);
            setVariantId(preferred?.id ?? fallback?.id);
            setAvailable(Boolean(preferred ?? fallback));
            setState(preferred || fallback ? 'idle' : 'error');
            if (!preferred && !fallback) setError('Unavailable');
        }).catch(() => {
            if (!controller.signal.aborted) {
                setState('error');
                setError('Try again');
            }
        });

        const onVariantChange = (event: Event) => {
            const variant = (event as VariantChangeEvent).detail?.variant;
            const nextVariantId = variant?.id;
            if (typeof nextVariantId !== 'number' || !Number.isSafeInteger(nextVariantId)) return;
            pageVariantChanged.current = true;
            setVariantId(nextVariantId);
            setAvailable(variant?.available !== false);
            setState('idle');
            setError('');
        };
        document.addEventListener('variant:change', onVariantChange, true);
        return () => {
            controller.abort();
            document.removeEventListener('variant:change', onVariantChange, true);
        };
    }, [handle, initialVariantId]);

    const addCurrentProduct = async () => {
        if (inFlight.current || !variantId || !available) return;
        inFlight.current = true;
        setState('busy');
        setError('');
        let mutationStarted = false;

        try {
            const { products } = await loadKit([handle]);
            const variant = products[0]?.variants.find(candidate => candidate.id === variantId);
            if (!variant?.available) throw new Error('Choose an available option');
            await addKitToCart([{ id: variant.id, quantity: 1 }], () => { mutationStarted = true; });
            setState('added');
            window.setTimeout(() => setState('idle'), 2400);
        } catch (caughtError) {
            setState('error');
            setError(mutationStarted
                ? 'Check cart'
                : caughtError instanceof Error ? caughtError.message : 'Try again');
        } finally {
            inFlight.current = false;
        }
    };

    const label = state === 'loading'
        ? 'Loading…'
        : state === 'busy'
            ? 'Adding…'
            : state === 'added'
                ? 'Added'
                : state === 'error'
                    ? error
                    : available ? 'Add to cart' : 'Unavailable';

    return <button
        type="button"
        className={`ai-chatbot__current-product-add ${state === 'added' ? 'ai-chatbot__current-product-add--added' : ''}`}
        onClick={addCurrentProduct}
        disabled={state === 'loading' || state === 'busy' || !available || !variantId}
        aria-label="Add the current product to cart"
        title={state === 'error' ? error : undefined}
    >
        {state === 'added' ? <Check aria-hidden="true" /> : <ShoppingBag aria-hidden="true" />}
        <span>{label}</span>
    </button>;
}
