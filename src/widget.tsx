import type React from "react"

import { useMemo, useState, useRef, useEffect, useCallback } from "react"

import "./widget.css"
import ChatbotHeader from "./components/chatbot-header"
import type { Message, ThemeInput, ThemeTokens } from "./utils/types"
import ChatbotMessage from "./components/chatbot-message"
import TypingIndicator from "./components/typing-indicator"
import { resolveThemeTokens, toThemeCssVariables } from "./utils/styles"
import NotificationBadge from "./components/notification-badge"
import ChatbotInput from "./components/chatbot-input"
import ChatbotOpenButton from "./components/chatbot-open-btn"
import { sleep } from "./utils/helpers"
import ChatbotPrompt from "./components/chatbot-prompt"
import { getDialog, resetDialogSession, sendMessageToBot, type PublicChatApiMessage, type StorefrontContext } from "./utils/api"
import { useFbIosWebviewClass } from "./hooks/useFbIosWebviewClass"
import type { ShopifyCartConfig } from './utils/shopify-kit'
import { isShopifyProductHandle } from './utils/shopify-kit'
import ProactiveNotification from "./components/proactive-notification"
import CurrentProductAction from "./components/current-product-action"

export type WidgetContext = {
  open: {
    isOpen: boolean,
    setIsOpen: React.Dispatch<React.SetStateAction<boolean>>
  },
  messageOptions: {
    messages: Message[],
    setMessages: React.Dispatch<React.SetStateAction<Message[]>>,
  },
  input: {
    inputValue: string,
    setInputValue: React.Dispatch<React.SetStateAction<string>>,
  },
  promptsOptions: {
    prompts: string[],
    setPrompts: React.Dispatch<React.SetStateAction<string[]>>
  },
  scrollToBottom: () => void
};

export type WidgetPositionPreset =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left"
  | "bottom-center"
  | "top-center"
  | "center-right"
  | "center-left"
  | "center";

export type WidgetPositionMode = "preset" | "coordinates" | "trigger";

export type WidgetPosition = {
  mode?: WidgetPositionMode;
  preset?: WidgetPositionPreset;
  x?: number | string;
  y?: number | string;
  gap?: number;
  offsetX?: number;
  offsetY?: number;
};

export type MessageInputPosition = "bottom" | "top";

export type ProactiveEngagementConfig = {
  enabled?: boolean;
  hideOnMobile?: boolean;
  delayMs?: number;
  idleMs?: number;
  highIntentDelayMs?: number;
  highIntentIdleMs?: number;
  productDelayMs?: number;
  productIdleMs?: number;
  cooldownMs?: number;
  maxPromptsPerSession?: number;
  message?: string;
  messages?: string[];
  highIntentMessage?: string;
  highIntentMessages?: string[];
  productMessage?: string;
  productMessages?: string[];
  highIntentPaths?: string[];
  highIntentSelectors?: string[];
};

export type ChatbotWidgetProps = {
  shopifyCart?: ShopifyCartConfig;
  theme?: ThemeInput,
  themeTokens?: Partial<ThemeTokens>,
  notificationBadge?: boolean,
  openTriggerId?: string,
  position?: WidgetPosition,
  messageInputPosition?: MessageInputPosition;
  proactiveEngagement?: ProactiveEngagementConfig;
  storefrontContext?: StorefrontContext;

  // Function to execute depending on the page the user is on
  // Context contains all methods for working with the widget context
  pageContext?: Record<string, {
    exec: (context: WidgetContext) => void;
    timer: number; // How long the user needs to be on the page to call the function (ms)
  }>;

  chatPrompts?: string[];
  apiBaseUrl: string;
  greeting?: string;
  greetingOutside?: boolean;

  title?: string;
  imageUrl?: string;
  imageWidth?: string;
  launcherImageUrl?: string;
  launcherImageAlt?: string;
  launcherLabel?: string;
  launcherPulse?: boolean;
}

const PRESET_LAYOUTS: Record<WidgetPositionPreset, {
  containerClassName: string;
  windowClassName: string;
  windowOriginClassName: string;
}> = {
  "bottom-right": {
    containerClassName: "bottom-1 right-1 md:bottom-6 md:right-6",
    windowClassName: "bottom-15 sm:bottom-16 right-0",
    windowOriginClassName: "origin-bottom-right"
  },
  "bottom-left": {
    containerClassName: "bottom-1 left-1 md:bottom-6 md:left-6",
    windowClassName: "bottom-15 sm:bottom-16 left-0",
    windowOriginClassName: "origin-bottom-left"
  },
  "top-right": {
    containerClassName: "top-1 right-1 md:top-6 md:right-6",
    windowClassName: "top-15 sm:top-16 right-0",
    windowOriginClassName: "origin-top-right"
  },
  "top-left": {
    containerClassName: "top-1 left-1 md:top-6 md:left-6",
    windowClassName: "top-15 sm:top-16 left-0",
    windowOriginClassName: "origin-top-left"
  },
  "bottom-center": {
    containerClassName: "bottom-1 left-1/2 -translate-x-1/2 md:bottom-6",
    windowClassName: "bottom-15 sm:bottom-16 left-1/2 -translate-x-1/2",
    windowOriginClassName: "origin-bottom"
  },
  "top-center": {
    containerClassName: "top-1 left-1/2 -translate-x-1/2 md:top-6",
    windowClassName: "top-15 sm:top-16 left-1/2 -translate-x-1/2",
    windowOriginClassName: "origin-top"
  },
  "center-right": {
    containerClassName: "top-1/2 right-1 -translate-y-1/2 md:right-6",
    windowClassName: "top-1/2 right-15 sm:right-16 -translate-y-1/2",
    windowOriginClassName: "origin-right"
  },
  "center-left": {
    containerClassName: "top-1/2 left-1 -translate-y-1/2 md:left-6",
    windowClassName: "top-1/2 left-15 sm:left-16 -translate-y-1/2",
    windowOriginClassName: "origin-left"
  },
  "center": {
    containerClassName: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
    windowClassName: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
    windowOriginClassName: "origin-center"
  }
};

const DEFAULT_POSITION_PRESET: WidgetPositionPreset = "bottom-right";
const DEFAULT_HIGH_INTENT_PATHS = ["/cart", "/checkout", "/checkouts"];
const DEFAULT_HIGH_INTENT_SELECTORS = [
  'form[action*="/cart"] [name="checkout"]',
  'a[href*="/checkout"]',
  '.shopify-payment-button'
];
const PROACTIVE_STORAGE_KEY_PREFIX = "chatbot-widget-proactive:v2:";

type ProactiveStorageState = { count: number; lastShownAt: number };

const readProactiveState = (key: string): ProactiveStorageState => {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as Partial<ProactiveStorageState> | null;
    return {
      count: Number.isInteger(parsed?.count) && Number(parsed?.count) >= 0 ? Number(parsed?.count) : 0,
      lastShownAt: Number.isFinite(parsed?.lastShownAt) ? Number(parsed?.lastShownAt) : 0
    };
  } catch {
    return { count: 0, lastShownAt: 0 };
  }
};

const writeProactiveState = (key: string, state: ProactiveStorageState) => {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    // sessionStorage may be unavailable in private or embedded browsing modes.
  }
};

const proactiveMessages = (messages: string[] | undefined, legacyMessage: string | undefined, fallback: string): string[] => {
  const configured = messages?.filter(message => typeof message === "string" && message.trim()).map(message => message.trim()) ?? [];
  if (configured.length > 0) return configured;
  if (legacyMessage?.trim()) return [legacyMessage.trim()];
  return [fallback];
};

const mapApiMessage = (message: PublicChatApiMessage): Message => ({
  content: message.text,
  sender: message.type === "INPUT" ? "user" : "bot"
});

const toCssLength = (value: number | string | undefined): string | undefined => {
  if (typeof value === "number") return `${value}px`;
  if (typeof value === "string") return value;
  return undefined;
};

const isWidgetPositionPreset = (value: unknown): value is WidgetPositionPreset => {
  return typeof value === "string" && value in PRESET_LAYOUTS;
};

export default function ChatbotWidget({
  shopifyCart,
  theme = 'boring',
  themeTokens,
  notificationBadge = true,
  openTriggerId,
  position,
  messageInputPosition = "bottom",
  proactiveEngagement,
  storefrontContext,
  greeting,
  pageContext,
  chatPrompts = [],
  apiBaseUrl,
  title = 'AI Assistant',
  imageUrl,
  imageWidth,
  launcherImageUrl,
  launcherImageAlt = 'Open chat with our assistant',
  launcherLabel,
  launcherPulse = false,
  greetingOutside = false
}: ChatbotWidgetProps) {
  const greetingMsg = useMemo<Message[]>(
    () => (greeting ? [{ content: greeting, sender: 'bot' }] : []),
    [greeting]
  );

  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>(greeting ? greetingMsg : [])
  const [inputValue, setInputValue] = useState("")
  const [isTyping, setIsTyping] = useState(false)
  const [isResetting, setIsResetting] = useState(false)
  const [resetError, setResetError] = useState<string>()
  const [showPrompts, setShowPrompts] = useState(true)
  const [isDialogLoaded, setIsDialogLoaded] = useState(false)
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const sessionEpochRef = useRef(0)
  const [prompts, setPrompts] = useState<string[]>(chatPrompts)
  const [displayNotify, setDisplayNotify] = useState(notificationBadge)
  const [proactiveNotice, setProactiveNotice] = useState<string>()
  const [proactiveDismissed, setProactiveDismissed] = useState(false)
  const currentProductHandles = useMemo(() => {
    if (!shopifyCart || storefrontContext?.pageType?.toLowerCase() !== 'product') return [];
    const handle = storefrontContext.product?.handle;
    return isShopifyProductHandle(handle) ? [handle] : [];
  }, [shopifyCart, storefrontContext]);
  const currentProductVariantId = useMemo(() => {
    const selectedVariant = storefrontContext?.product?.selectedOrFirstAvailableVariant;
    if (!selectedVariant || typeof selectedVariant !== 'object' || Array.isArray(selectedVariant)) return undefined;
    const id = (selectedVariant as Record<string, unknown>).id;
    return Number.isSafeInteger(id) && Number(id) > 0 ? Number(id) : undefined;
  }, [storefrontContext]);
  const normalizedOpenTriggerId = openTriggerId?.trim()
  const shouldRenderDefaultOpenButton = !normalizedOpenTriggerId
  const [triggerWindowInlineStyle, setTriggerWindowInlineStyle] = useState<React.CSSProperties>()

  const requestedPositionMode: WidgetPositionMode = position?.mode ?? "preset"
  const hasCoordinates = position?.x !== undefined && position?.y !== undefined
  const canUseTriggerMode = requestedPositionMode === "trigger" && Boolean(normalizedOpenTriggerId)
  const effectivePositionMode: WidgetPositionMode = canUseTriggerMode
    ? "trigger"
    : requestedPositionMode === "coordinates" && hasCoordinates
      ? "coordinates"
      : "preset"

  const resolvedPreset: WidgetPositionPreset = isWidgetPositionPreset(position?.preset)
    ? position.preset
    : DEFAULT_POSITION_PRESET

  const presetLayout = PRESET_LAYOUTS[resolvedPreset]
  const resolvedTheme = useMemo(
    () => resolveThemeTokens(theme, themeTokens),
    [theme, themeTokens]
  );
  const themeCssVariables = useMemo(
    () => toThemeCssVariables(resolvedTheme),
    [resolvedTheme]
  );

  const updateTriggerWindowPosition = useCallback((explicitTriggerElement?: HTMLElement | null) => {
    if (effectivePositionMode !== "trigger") return;

    const triggerElement = explicitTriggerElement ?? (
      normalizedOpenTriggerId ? document.getElementById(normalizedOpenTriggerId) : null
    );
    if (!triggerElement) return;

    const rect = triggerElement.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const sidePadding = 12;
    const gap = position?.gap ?? 12;
    const offsetX = position?.offsetX ?? 0;
    const offsetY = position?.offsetY ?? 0;

    const windowWidth = Math.min(384, viewportWidth - sidePadding * 2);
    const responsiveHeightRatio = viewportWidth < 640 ? 0.78 : 0.70;
    const windowHeight = Math.min(
      760,
      Math.round(viewportHeight * responsiveHeightRatio),
      viewportHeight - sidePadding * 2
    );

    const canFitRight = rect.right + gap + windowWidth + sidePadding <= viewportWidth;

    let left = canFitRight
      ? rect.right + gap + offsetX
      : rect.left - windowWidth - gap + offsetX;

    left = Math.min(
      Math.max(sidePadding, left),
      viewportWidth - windowWidth - sidePadding
    );

    let top = rect.top + (rect.height / 2) - (windowHeight / 2) + offsetY;

    top = Math.min(
      Math.max(sidePadding, top),
      viewportHeight - windowHeight - sidePadding
    );

    setTriggerWindowInlineStyle({
      left: `${left}px`,
      top: `${top}px`,
      width: `${windowWidth}px`,
      bottom: "auto"
    });
  }, [
    effectivePositionMode,
    normalizedOpenTriggerId,
    position?.gap,
    position?.offsetX,
    position?.offsetY
  ]);

  // If this is a shitty Facebook browser, 
  // class fb-ios-webview set for the widget
  useFbIosWebviewClass();

  useEffect(() => {
    if (requestedPositionMode === "trigger" && !normalizedOpenTriggerId) {
      console.warn(`[ChatbotWidget] "position.mode=trigger" requires "openTriggerId". Falling back to preset mode.`);
    }

    if (requestedPositionMode === "coordinates" && !hasCoordinates) {
      console.warn(`[ChatbotWidget] "position.mode=coordinates" requires both "x" and "y". Falling back to preset mode.`);
    }
  }, [hasCoordinates, normalizedOpenTriggerId, requestedPositionMode]);

  useEffect(() => {
    if (!normalizedOpenTriggerId) return;

    const handleTriggerClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const triggerElement = document.getElementById(normalizedOpenTriggerId);
      if (!triggerElement) return;

      if (triggerElement === target || triggerElement.contains(target)) {
        if (effectivePositionMode === "trigger") {
          updateTriggerWindowPosition(triggerElement);
        }
        setIsOpen(true);
      }
    };

    document.addEventListener("click", handleTriggerClick);
    return () => {
      document.removeEventListener("click", handleTriggerClick);
    };
  }, [effectivePositionMode, normalizedOpenTriggerId, updateTriggerWindowPosition]);

  useEffect(() => {
    if (effectivePositionMode !== "trigger" || !isOpen) return;

    const handleViewportChange = () => {
      updateTriggerWindowPosition();
    };

    handleViewportChange();
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);

    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [effectivePositionMode, isOpen, updateTriggerWindowPosition]);

  const scrollToBottom = useCallback(() => {
    const messagesContainer = messagesContainerRef.current;
    if (!messagesContainer) return;

    messagesContainer.scrollTo({
      top: messagesContainer.scrollHeight,
      behavior: "smooth"
    });
  }, []);

  const scrollToLatestMessage = useCallback(() => {
    const messagesContainer = messagesContainerRef.current;
    if (!messagesContainer) return;

    if (messageInputPosition === "top") {
      messagesContainer.scrollTo({
        top: 0,
        behavior: "smooth"
      });
      return;
    }

    messagesContainer.scrollTo({
      top: messagesContainer.scrollHeight,
      behavior: "smooth"
    });
  }, [messageInputPosition]);

  // trigger for new messages
  useEffect(() => {
    const countUserMessages = messages.filter(message => message.sender === 'user');

    if (countUserMessages.length > 0) setShowPrompts(false);
    else setShowPrompts(true);

    scrollToLatestMessage()
  }, [messages, scrollToLatestMessage])

  useEffect(() => {
    setMessages(greeting ? [{ content: greeting, sender: 'bot' }] : []);
    setIsDialogLoaded(false);
  }, [apiBaseUrl, greeting]);

  // get last dialog
  useEffect(() => {
    if (isOpen && !isDialogLoaded) {
      let isActive = true;
      const sessionEpoch = sessionEpochRef.current;

      getDialog({ apiBaseUrl })
        .then(dialog => {
          if (!isActive || sessionEpoch !== sessionEpochRef.current) return;
          const history = dialog.map(mapApiMessage);
          setMessages([...greetingMsg, ...history]);
          setIsDialogLoaded(true);
        })
        .catch(error => {
          if (!isActive || sessionEpoch !== sessionEpochRef.current) return;
          console.error("Failed to load chat history", error);
        })
        .finally(() => {
          if (isActive && sessionEpoch === sessionEpochRef.current) setIsDialogLoaded(true);
        });

      return () => {
        isActive = false;
      };
    }
  }, [apiBaseUrl, greetingMsg, isDialogLoaded, isOpen]);

  useEffect(() => {
    const proactiveConfig = proactiveEngagement;
    if (!proactiveConfig?.enabled || isOpen || proactiveDismissed || !shouldRenderDefaultOpenButton) return;

    const configuredPaths = proactiveConfig.highIntentPaths ?? DEFAULT_HIGH_INTENT_PATHS;
    const configuredSelectors = proactiveConfig.highIntentSelectors ?? DEFAULT_HIGH_INTENT_SELECTORS;
    const isHighIntent = () => {
      const currentPath = window.location.pathname.toLowerCase();
      const isHighIntentPath = configuredPaths.some(path => {
        const normalizedPath = path.trim().toLowerCase();
        return normalizedPath.length > 0 && (currentPath === normalizedPath || currentPath.startsWith(`${normalizedPath}/`));
      });
      const hasHighIntentControl = configuredSelectors.some(selector => {
        try { return Boolean(document.querySelector(selector)); }
        catch { return false; }
      });
      return isHighIntentPath || hasHighIntentControl;
    };
    const isProductPage = storefrontContext?.pageType?.toLowerCase() === "product" && Boolean(storefrontContext.product);
    const cooldownMs = Math.max(0, proactiveConfig.cooldownMs ?? 10 * 60_000);
    const maxPrompts = Math.max(1, proactiveConfig.maxPromptsPerSession ?? 1);
    const getEngagementKind = () => isProductPage ? "product" : isHighIntent() ? "high-intent" : "general";
    const getStorageKey = (kind: string) => `${PROACTIVE_STORAGE_KEY_PREFIX}${apiBaseUrl}:${kind}`;
    let timer: number | undefined;

    const schedule = () => {
      window.clearTimeout(timer);
      const engagementKind = getEngagementKind();
      const storageKey = getStorageKey(engagementKind);
      const state = readProactiveState(storageKey);
      if (state.count >= maxPrompts) return;
      const displayDelayMs = Math.max(1_000, engagementKind === "product"
        ? proactiveConfig.productDelayMs ?? proactiveConfig.productIdleMs ?? proactiveConfig.delayMs ?? proactiveConfig.idleMs ?? 30_000
        : engagementKind === "high-intent"
          ? proactiveConfig.highIntentDelayMs ?? proactiveConfig.highIntentIdleMs ?? proactiveConfig.delayMs ?? proactiveConfig.idleMs ?? 12_000
          : proactiveConfig.delayMs ?? proactiveConfig.idleMs ?? 30_000);
      const cooldownRemaining = Math.max(0, state.lastShownAt + cooldownMs - Date.now());
      timer = window.setTimeout(() => {
        if (document.hidden) {
          schedule();
          return;
        }

        const latestKind = getEngagementKind();
        const latestStorageKey = getStorageKey(latestKind);
        const latestState = readProactiveState(latestStorageKey);
        if (latestState.count >= maxPrompts || Date.now() < latestState.lastShownAt + cooldownMs) {
          schedule();
          return;
        }

        const availableMessages = latestKind === "product"
          ? proactiveMessages(proactiveConfig.productMessages, proactiveConfig.productMessage, "Questions about this product? Ask me.")
          : latestKind === "high-intent"
            ? proactiveMessages(proactiveConfig.highIntentMessages, proactiveConfig.highIntentMessage, "Still deciding? I can help you choose.")
            : proactiveMessages(proactiveConfig.messages, proactiveConfig.message, "Need a hand choosing? Ask me.");
        const message = availableMessages[latestState.count % availableMessages.length];
        writeProactiveState(latestStorageKey, { count: latestState.count + 1, lastShownAt: Date.now() });
        setProactiveNotice(message);
      }, Math.max(displayDelayMs, cooldownRemaining));
    };

    let highIntentObserved = isHighIntent();
    const checkoutControlObserver = new MutationObserver(() => {
      const nextHighIntent = isHighIntent();
      if (nextHighIntent && !highIntentObserved) schedule();
      highIntentObserved = nextHighIntent;
    });
    checkoutControlObserver.observe(document.body, { childList: true, subtree: true });
    schedule();

    return () => {
      window.clearTimeout(timer);
      checkoutControlObserver.disconnect();
    };
  }, [apiBaseUrl, isOpen, proactiveDismissed, proactiveEngagement, shouldRenderDefaultOpenButton, storefrontContext]);

  // exec additional actions with the context
  useEffect(() => {
    const currentPath = window.location.pathname;

    if (pageContext) {
      for (const [path, { exec, timer }] of Object.entries(pageContext)) {
        if (path === currentPath) {
          execPageContext(timer, exec);
          break;
        }
      }
    }
    // pageContext should trigger only when mapping changes, not on each state update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageContext]);

  useEffect(() => {
    if (isOpen) {
      setProactiveNotice(undefined)
      if (displayNotify) setDisplayNotify(false)
    }
  }, [displayNotify, isOpen])

  const execPageContext = async (timer: number, exec: (context: WidgetContext) => void) => {
    await sleep(timer);
    exec({
      open: { isOpen, setIsOpen },
      messageOptions: { messages, setMessages },
      input: { inputValue, setInputValue },
      promptsOptions: { prompts, setPrompts },
      scrollToBottom
    });
  }

  const handleSendMessage = async (customeInput?: string) => {
    // if (input) setInputValue(input)
    const input = customeInput ? customeInput : inputValue.trim();
    if (!input) return

    setResetError(undefined)

    // add user message
    const newMessage: Message = {
      content: input,
      sender: "user",
    }
    setMessages((prev) => [...prev, newMessage])

    setInputValue("")
    setIsTyping(true)

    try {
      const answer = await sendMessageToBot(input, { apiBaseUrl, shopifyCart, storefrontContext })

      const botResponse: Message = {
        content: answer,
        sender: "bot",
      }
      setMessages((prev) => [...prev, botResponse])
    } catch {
      const errorMessage: Message = {
        content:
          "Unfortunately, an error occurred while processing your request.",
        sender: "bot",
      }
      setMessages((prev) => [...prev, errorMessage])
    } finally {
      setIsTyping(false)
    }

  }

  const handleResetDialog = async () => {
    if (isResetting || isTyping) return;

    const shouldReset = window.confirm(
      "Start a new conversation? Your current chat history will be deleted."
    );
    if (!shouldReset) return;

    setIsResetting(true);
    setResetError(undefined);

    try {
      await resetDialogSession({ apiBaseUrl });
      sessionEpochRef.current += 1;
      setMessages([...greetingMsg]);
      setInputValue("");
      setIsDialogLoaded(true);
    } catch (error) {
      console.error("Failed to reset chat session", error);
      setResetError("Couldn’t start a new conversation. Please try again.");
    } finally {
      setIsResetting(false);
    }
  }

  const handleKeyPress = async (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      await handleSendMessage()
    }
  }

  const widgetContainerClassName = effectivePositionMode === "coordinates"
    ? "fixed z-50 ai-chatbot ai-chatbot-root"
    : `fixed z-50 ai-chatbot ai-chatbot-root ${presetLayout.containerClassName}`

  const widgetContainerInlineStyle: React.CSSProperties = {
    ...(effectivePositionMode === "coordinates"
      ? {
        left: toCssLength(position?.x),
        top: toCssLength(position?.y)
      }
      : {}),
    ...themeCssVariables
  };

  const chatWindowClassName = `
    ${effectivePositionMode === "trigger" ? "fixed" : `absolute ${presetLayout.windowClassName} ${presetLayout.windowOriginClassName}`}
    w-86 sm:w-96 h-[78vh] sm:h-[70vh] max-h-[760px]
    transform transition-all duration-300 ease-in-out
    ai-chatbot-window
    ${isOpen ? "scale-100 opacity-100" : "scale-0 opacity-0 pointer-events-none"}
  `

  const chatWindowInlineStyle: React.CSSProperties | undefined = effectivePositionMode === "trigger"
    ? triggerWindowInlineStyle ?? { right: "16px", bottom: "80px", top: "auto" }
    : undefined

  const orderedMessages = messageInputPosition === "top"
    ? messages.map((message, index) => ({ message, index })).reverse()
    : messages.map((message, index) => ({ message, index }));

  const header = (
    <ChatbotHeader
      setIsOpen={setIsOpen}
      onReset={handleResetDialog}
      isResetting={isResetting}
      isResetDisabled={isResetting || isTyping}
      title={title}
      imageUrl={imageUrl}
      imageWidth={imageWidth}
    />
  );

  const input = (
    <ChatbotInput handleKeyPress={handleKeyPress} inputValue={inputValue} setInputValue={setInputValue} handleSendMessage={() => handleSendMessage()} />
  );

  return (
    <div className={widgetContainerClassName} style={widgetContainerInlineStyle}>
      {/* Chat Window */}
      <div
        className={chatWindowClassName}
        style={chatWindowInlineStyle}
      >
        <div
          className={`ai-chatbot-window-surface rounded-4xl shadow-2xl backdrop-blur-xl h-full flex flex-col overflow-hidden ${messageInputPosition === "top" ? "ai-chatbot-window-surface--input-top" : ""}`}
        >
          {messageInputPosition === "top" ? input : header}

          {resetError && (
            <div className="ai-chatbot__reset-error px-4 py-2 text-sm" role="alert">
              {resetError}
            </div>
          )}

          {/* Messages */}
          <div
            ref={messagesContainerRef}
            className="ai-chatbot__messages flex-1 flex flex-col h-full justify-between overflow-y-auto p-2 lg:p-4 space-y-2 lg:space-y-4"
          >
            <div className="space-y-4 ">
              {isTyping && messageInputPosition === "top" && (
                <TypingIndicator />
              )}

              {orderedMessages.map(({ message, index }, orderIndex) => (
                <ChatbotMessage
                  key={`${message.sender}-${index}`}
                  message={message}
                  index={orderIndex}
                  shopifyCart={shopifyCart}
                  suppressedKitHandles={currentProductHandles}
                />
              ))}

              {/* Typing Indicator */}
              {isTyping && messageInputPosition === "bottom" && (
                <TypingIndicator />
              )}

            </div>
            {/* Prompts, suggestions */}
            {showPrompts && <div className="flex gap-2 flex-wrap">
              {prompts.map(prompt => (
                <ChatbotPrompt key={prompt} prompt={prompt} handleSendMessage={handleSendMessage} />
              ))}
            </div>}
          </div>

          {messageInputPosition === "top" ? header : input}
        </div>
      </div>

      {(greetingOutside && greeting && !isOpen && displayNotify) && (
        <div className="pb-2">
          <ChatbotMessage message={{
            content: greeting,
            sender: 'bot'
          }} index={0} margin={false} />
        </div>
      )}

      {(shouldRenderDefaultOpenButton && !isOpen && proactiveNotice) && (
        <ProactiveNotification
          message={proactiveNotice}
          hideOnMobile={proactiveEngagement?.hideOnMobile}
          placement={resolvedPreset.startsWith("top") ? "below" : "above"}
          onOpen={() => {
            setProactiveNotice(undefined);
            setIsOpen(true);
          }}
          onDismiss={() => {
            setProactiveNotice(undefined);
            setProactiveDismissed(true);
          }}
        />
      )}

      {/* Chat Button */}
      {shouldRenderDefaultOpenButton && !(isOpen && effectivePositionMode === 'preset' && resolvedPreset === 'center') && (
        <div className="ai-chatbot__launcher-actions">
          {!isOpen && currentProductHandles.length === 1 && (
            <CurrentProductAction handle={currentProductHandles[0]} initialVariantId={currentProductVariantId} />
          )}
          <ChatbotOpenButton
            isOpen={isOpen}
            setIsOpen={setIsOpen}
            imageUrl={launcherImageUrl}
            imageAlt={launcherImageAlt}
            label={launcherLabel}
            pulse={launcherPulse}
          />
        </div>
      )}

      {(shouldRenderDefaultOpenButton && !isOpen && displayNotify && !greetingOutside && !proactiveNotice) && (<NotificationBadge />)}
    </div>
  )
}
