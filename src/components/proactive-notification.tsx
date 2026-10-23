import { ChevronRight } from "lucide-react";

export default function ProactiveNotification({
    message,
    placement = "above",
    onOpen
}: {
    message: string;
    placement?: "above" | "below";
    onOpen: () => void;
}) {
    return (
        <div
            className={`ai-chatbot__proactive-notice ai-chatbot__proactive-notice--${placement}`}
            role="status"
            aria-live="polite"
        >
            <button type="button" onClick={onOpen} className="ai-chatbot__proactive-notice-button">
                <span>{message}</span>
                <ChevronRight className="ai-chatbot__proactive-notice-arrow" aria-hidden="true" />
            </button>
        </div>
    );
}
