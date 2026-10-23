import { MessageCircle, X } from "lucide-react";

export default function ChatbotOpenButton({
    setIsOpen,
    isOpen,
    imageUrl,
    imageAlt = "Open chat",
    label,
    pulse = false
}: {
    setIsOpen: (value: boolean) => void;
    isOpen: boolean;
    imageUrl?: string;
    imageAlt?: string;
    label?: string;
    pulse?: boolean;
}) {
    const branded = Boolean(imageUrl || label);

    return (
        <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "Close chat" : imageAlt}
            className={`chatbot-open-btn
                ${branded ? "chatbot-open-btn--branded min-h-14" : "w-14 h-14"}
                ${pulse ? "chatbot-open-btn--pulse" : ""}
                rounded-full shadow-2xl items-center justify-center
                transition-all duration-300 transform cursor-pointer backdrop-blur-xl
                ${isOpen ? "rotate-180" : "rotate-0"}
            `}
        >
            {isOpen
                ? <X className="w-6 h-6" />
                : <>
                    {imageUrl
                        ? <img className="chatbot-open-btn__logo" src={imageUrl} alt="" />
                        : <MessageCircle className="w-6 h-6" />}
                    {label && <span className="chatbot-open-btn__label">{label}</span>}
                </>}
        </button>
    )
}
