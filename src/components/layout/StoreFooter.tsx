import { Link } from "@tanstack/react-router";
import logo from "../../assests/logo.png"

export function StoreFooter() {
  return (
    <footer className="bg-surface-container-low text-on-surface border-t border-outline-variant/20 pt-5 sm:pt-8 pb-14 md:pb-8">
      <div className="max-w-[1320px] mx-auto px-margin-desktop">
        <div className="grid grid-cols-1 justify-items-center gap-5 mb-6 text-center sm:gap-8 sm:mb-12 md:grid-cols-2 md:justify-items-stretch md:text-left lg:grid-cols-5">
          {/* Brand Info */}
          <div className="flex flex-col items-center gap-3 text-center sm:gap-4 md:items-start md:text-left lg:col-span-2">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-white font-black text-xl shadow-md">
                <img
                  src={logo}
                  alt="Sriman Smart Store"
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full rounded-xl object-contain"
                />
              </div>
              <div>
                <span className="font-headline-md text-headline-md font-bold text-primary block">
                  Srimanstore.in
                </span>
                {/* <span className="font-label-badge text-[10px] tracking-wider uppercase text-secondary font-semibold">
                  Smart Store
                </span> */}
              </div>
            </div>
            <p className="hidden sm:block mx-auto max-w-sm font-body-sm text-body-sm leading-relaxed text-on-surface-variant md:mx-0">
              South India's most authentic grains, spices, masalas, refined oil delivered with single-store purity in 60 minutes.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href="https://api.whatsapp.com/send?text=SriAmmanStore"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#128C7E] font-headline-sm text-xs font-bold transition-colors"
              >
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
                  <path d="M12.04 2a9.94 9.94 0 0 0-8.52 15.06L2.2 22l5.08-1.29A10 10 0 1 0 12.04 2Zm0 18.18a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.02.77.8-2.94-.2-.31a8.17 8.17 0 1 1 6.85 3.79Zm4.48-6.12c-.25-.12-1.48-.73-1.71-.81-.23-.08-.4-.12-.57.12-.17.25-.65.81-.8.98-.14.16-.29.18-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.48-1.38-1.73-.15-.25-.02-.39.1-.51.1-.1.25-.29.37-.43.12-.14.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.57-1.37-.78-1.88-.2-.49-.41-.42-.57-.43h-.49c-.17 0-.43.06-.66.31-.23.25-.87.85-.87 2.08s.89 2.41 1.01 2.58c.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.53.59.19 1.12.16 1.55.1.47-.07 1.48-.61 1.69-1.2.21-.59.21-1.1.15-1.2-.06-.1-.23-.16-.48-.29Z" />
                </svg>
                <span>WhatsApp Help</span>
              </a>
              <a
                href="tel:+916385860638"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface font-headline-sm text-xs font-bold transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">call</span>
                <span>+91 63858 60638</span>
              </a>
            </div>
          </div>

          {/* Customer Care */}
          <div className="hidden sm:block text-center md:text-left">
            <h4 className="font-headline-sm text-sm font-bold text-on-surface mb-3 uppercase tracking-wider">
              Customer Hub
            </h4>
            <ul className="space-y-2 font-body-sm text-xs text-on-surface-variant">
              <li>
                <Link to="/orders" search={{} as any} className="hover:text-primary transition-colors">
                  My Orders
                </Link>
              </li>
              <li>
                <Link to="/rewards" className="hover:text-primary transition-colors">
                  Smart Coins & Rewards
                </Link>
              </li>
              <li>
                <Link to="/vip" className="hover:text-primary transition-colors">
                  VIP Benefits
                </Link>
              </li>
              <li>
                <Link to="/refer" className="hover:text-primary transition-colors">
                  Refer & Earn
                </Link>
              </li>
              <li>
                <Link to="/help" search={{ tab: "report" }} className="hover:text-primary transition-colors">
                  Report a Problem
                </Link>
              </li>
              <li>
                <Link to="/help" search={{ tab: "request" }} className="hover:text-primary transition-colors">
                  Request a Product
                </Link>
              </li>
            </ul>
          </div>

          {/* Trust & Legal */}
          <div className="hidden sm:block text-center md:text-left">
            <h4 className="font-headline-sm text-sm font-bold text-on-surface mb-3 uppercase tracking-wider">
              Policies
            </h4>
            <ul className="space-y-2 font-body-sm text-xs text-on-surface-variant">
              <li>
                <Link
                  to="/policies"
                  search={{ tab: "privacy" }}
                  className="hover:text-primary transition-colors"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to="/policies"
                  search={{ tab: "terms" }}
                  className="hover:text-primary transition-colors"
                >
                  Terms & Conditions
                </Link>
              </li>
              <li>
                <Link
                  to="/policies"
                  search={{ tab: "shipping" }}
                  className="hover:text-primary transition-colors"
                >
                  Shipping & Geofence
                </Link>
              </li>
              <li>
                <Link
                  to="/policies"
                  search={{ tab: "refund" }}
                  className="hover:text-primary transition-colors"
                >
                  Refund & Return SLA
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="hidden sm:flex pt-4 sm:pt-8 border-t border-outline-variant/20 flex-col md:flex-row items-center justify-between gap-2 sm:gap-4 text-center text-[10px] sm:text-xs text-on-surface-variant md:text-left">
          <p className="hidden sm:block">© 2026 Sriman Smart Store. Single-store purity guaranteed. FSSAI Reg: #12421008000412</p>
          <div className="hidden sm:flex flex-wrap items-center justify-center gap-x-4 gap-y-2 md:justify-end">
            <span className="flex items-center gap-1 text-primary font-semibold">
              <span className="material-symbols-outlined text-[16px]">verified</span>
              100% Quality Assured
            </span>
            <span className="flex items-center gap-1 text-secondary font-semibold">
              <span className="material-symbols-outlined text-[16px]">bolt</span>
              60 Min Express Delivery
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

