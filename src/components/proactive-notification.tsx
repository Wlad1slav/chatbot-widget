import { ChevronRight, X } from "lucide-react";

export default function ProactiveNotification({
    message,
    placement = "above",
    hideOnMobile = false,
    onOpen,
    onDismiss
}: {
    message: string;
    placement?: "above" | "below";
    hideOnMobile?: boolean;
    onOpen: () => void;
    onDismiss: () => void;
}) {
    return (
        <div
            className={`ai-chatbot__proactive-notice ai-chatbot__proactive-notice--${placement}${hideOnMobile ? " ai-chatbot__proactive-notice--hide-mobile" : ""}`}
            role="status"
            aria-live="polite"
        >
            <button type="button" onClick={onOpen} className="ai-chatbot__proactive-notice-button">
                <span>{message}</span>
                <ChevronRight className="ai-chatbot__proactive-notice-arrow" aria-hidden="true" />
            </button>
            <button type="button" onClick={onDismiss} className="ai-chatbot__proactive-notice-dismiss" aria-label="Dismiss suggestion">
                <X aria-hidden="true" />
            </button>
        </div>
    );
}
