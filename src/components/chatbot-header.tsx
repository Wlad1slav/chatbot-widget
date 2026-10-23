import { Bot, LoaderCircle, RotateCcw, X } from "lucide-react";

export default function ChatbotHeader({ setIsOpen, onReset, isResetting, isResetDisabled, title, imageUrl, imageWidth }: {
    setIsOpen: (isOpen: boolean) => void;
    onReset: () => void;
    isResetting: boolean;
    isResetDisabled: boolean;
    title: string;
    imageUrl?: string;
    imageWidth?: string;
}) {
    return (
        <div className="widget-header p-4 flex items-center justify-between">
            <div className="flex items-center space-x-3">
                {/* Logo */}
                <div className="widget-header__logo rounded-full flex items-center justify-center">
                    {imageUrl ? (
                        <img
                            src={imageUrl}
                            alt="chatbot logo"
                            style={{
                                width: imageWidth
                            }}
                        />
                    ) : <Bot className="w-6 h-6 widget-header__logo-icon" />}
                </div>
                <div>
                    <h3 className="widget-header__title font-semibold text-xl mb-0">{title}</h3>
                    <p className="widget-header__status text-sm mb-0">Online</p>
                </div>
            </div>
            <div className="widget-header__actions flex items-center space-x-1">
                <button
                    type="button"
                    onClick={onReset}
                    disabled={isResetDisabled}
                    aria-label={isResetting ? "Starting a new conversation" : "Start a new conversation"}
                    title={isResetting ? "Starting a new conversation" : "Start a new conversation"}
                    className="widget-header__action rounded-full p-1 transition-colors"
                >
                    {isResetting
                        ? <LoaderCircle className="w-5 h-5 animate-spin" />
                        : <RotateCcw className="w-5 h-5" />}
                </button>
                <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Close conversation window"
                    title="Close conversation window"
                    className="widget-header__action rounded-full p-1 transition-colors"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>
        </div>
    );
}
