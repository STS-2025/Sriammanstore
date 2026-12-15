import { useId } from "react";
import { createPortal } from "react-dom";
import { Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";

/**
 * Builds the canonical share URL for a product detail page with optional referral attribution.
 */
export function buildProductShareUrl({
  productId,
  origin,
  referralCode,
}: {
  productId: string;
  origin: string;
  referralCode?: string | undefined;
}): string {
  const url = new URL("/product", origin);
  url.searchParams.set("id", productId);
  if (referralCode) {
    url.searchParams.set("ref", referralCode);
  }
  return url.toString();
}

/**
 * Curved forward share arrow icon used on product cards and product detail pages.
 */
export function ShareArrowIcon({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M14 8.2V5.1a.6.6 0 0 1 1-.44l6 5.9a.65.65 0 0 1 0 .92l-6 5.9a.6.6 0 0 1-1-.44V14c-4.8 0-8.3 1.7-10.8 5.2.9-6.2 4.5-11 10.8-11Z" />
    </svg>
  );
}

function ShareOptionIcon({ name }: { name: string }) {
  if (name === "WhatsApp") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
          <path d="M12.04 2a9.94 9.94 0 0 0-8.52 15.06L2.2 22l5.08-1.29A10 10 0 1 0 12.04 2Zm0 18.18a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.02.77.8-2.94-.2-.31a8.17 8.17 0 1 1 6.85 3.79Zm4.48-6.12c-.25-.12-1.48-.73-1.71-.81-.23-.08-.4-.12-.57.12-.17.25-.65.81-.8.98-.14.16-.29.18-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.48-1.38-1.73-.15-.25-.02-.39.1-.51.1-.1.25-.29.37-.43.12-.14.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.57-1.37-.78-1.88-.2-.49-.41-.42-.57-.43h-.49c-.17 0-.43.06-.66.31-.23.25-.87.85-.87 2.08s.89 2.41 1.01 2.58c.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.53.59.19 1.12.16 1.55.1.47-.07 1.48-.61 1.69-1.2.21-.59.21-1.1.15-1.2-.06-.1-.23-.16-.48-.29Z" />
        </svg>
      </span>
    );
  }

  if (name === "Telegram") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#229ED9] text-white">
        <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="currentColor" aria-hidden="true">
          <path d="m21.7 4.35-3.27 15.42c-.25 1.09-.89 1.36-1.81.85l-5-3.69-2.41 2.32c-.27.27-.5.5-1.02.5l.36-5.09 9.26-8.37c.4-.36-.09-.56-.62-.2L5.74 13.31.8 11.77c-1.07-.34-1.09-1.07.22-1.59L20.34 2.8c.9-.33 1.68.21 1.36 1.55Z" />
        </svg>
      </span>
    );
  }

  if (name === "Facebook") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-end justify-center overflow-hidden rounded-full bg-[#0866FF] text-white">
        <span className="translate-y-0.5 text-[25px] font-black leading-none" aria-hidden="true">f</span>
      </span>
    );
  }

  if (name === "X") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black text-white">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
          <path d="M18.9 2H22l-6.78 7.75L23.2 22h-6.25l-4.9-7.56L5.44 22H2.3l7.25-8.28L1.8 2h6.4l4.43 6.96L18.9 2Zm-1.1 18h1.73L7.26 3.89H5.4L17.8 20Z" />
        </svg>
      </span>
    );
  }

  const Icon = name === "Email" ? Mail : MessageCircle;
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-container text-primary">
      <Icon size={17} strokeWidth={2} aria-hidden="true" />
    </span>
  );
}

interface ProductShareDialogProps {
  isOpen: boolean;
  productName: string;
  shareUrl: string;
  onClose: () => void;
}

/**
 * Modal portal presenting messaging, email, social share links, and clipboard copy for a product URL.
 */
export function ProductShareDialog({
  isOpen,
  productName,
  shareUrl,
  onClose,
}: ProductShareDialogProps) {
  const shareDialogTitleId = useId();

  if (!isOpen || typeof document === "undefined") {
    return null;
  }

  const shareMessage = `Check out ${productName}: ${shareUrl}`;
  const shareOptions = [
    { name: "WhatsApp", href: `https://wa.me/?text=${encodeURIComponent(shareMessage)}` },
    {
      name: "Telegram",
      href: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(`Check out ${productName}`)}`,
    },
    { name: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}` },
    {
      name: "X",
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(`Check out ${productName}`)}&url=${encodeURIComponent(shareUrl)}`,
    },
    {
      name: "Email",
      href: `mailto:?subject=${encodeURIComponent(productName)}&body=${encodeURIComponent(shareMessage)}`,
    },
    { name: "SMS", href: `sms:?body=${encodeURIComponent(shareMessage)}` },
  ];

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Product link copied");
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Could not copy the product link");
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/45 px-4 py-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={shareDialogTitleId}
        className="w-full max-w-sm rounded-3xl bg-surface-container-lowest p-5 text-on-surface shadow-2xl sm:p-6"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={shareDialogTitleId} className="text-lg font-bold">
              Share product
            </h2>
            <p className="mt-1 truncate text-sm text-on-surface-variant">{productName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share options"
            className="-mr-1 -mt-1 rounded-full p-2 text-on-surface-variant hover:bg-surface-container-low"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {shareOptions.map((option) => (
            <a
              key={option.name}
              href={option.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => {
                event.stopPropagation();
                onClose();
              }}
              className="flex min-h-12 items-center gap-2.5 rounded-xl border border-outline-variant/25 px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-surface-container-low"
            >
              <ShareOptionIcon name={option.name} />
              {option.name}
            </a>
          ))}
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void handleCopyShareLink();
          }}
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-on-primary transition-colors hover:bg-primary/90"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            content_copy
          </span>
          Copy link
        </button>
      </section>
    </div>,
    document.body
  );
}
