import type { CSSProperties } from "react";
import logo from "../../assests/logo.png";
import { Milk } from "lucide-react";
import { getRouteLoadingConfig } from "./routeLoadingConfig";

interface StoreLoadingScreenProps {
  label?: string;
  footnote?: string;
  routePath?: string | null;
}

/** Branded full-screen loading state shared by route transitions and pending pages. */
export function StoreLoadingScreen({
  label,
  footnote,
  routePath,
}: StoreLoadingScreenProps) {
  const config = getRouteLoadingConfig(routePath);
  const resolvedLabel = label || config.label;
  const resolvedFootnote = footnote || config.footnote;

  return (
    <div
      className="store-loading-screen"
      data-route-theme={config.key}
      style={
        {
          "--route-accent": config.accentColor,
          "--route-accent-soft": config.accentSoft,
        } as CSSProperties
      }
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {config.renderScene ? (
        config.renderScene()
      ) : (
        <div className="store-loading-scene" aria-hidden="true">
          {/* Fruit and carrot artwork adapted from the CC0 Health Icons nutrition set. */}
          <span className="store-loading-item store-loading-item-one">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <g fill="currentColor" fillRule="evenodd" clipRule="evenodd">
                <path d="M9.614 16.63c1.556-1.608 3.112-2.144 5.186-1.072 1.868.965 2.895 1.061 3.838 1.071.983-.01 2.052-.106 3.998-1.071 2.16-1.072 3.78-.536 5.401 1.072 1.91 1.896 2.5 3.87 2.701 5.361q.035.18.063.36a3.501 3.501 0 0 0-.912 6.306l-.079.203a3.5 3.5 0 1 0-3.52 6.02q-.142.176-.277.331c-.835.869-1.785 1.426-2.815 1.256-3.24-.537-3.78-.537-4.32-.537h-.47c-.518 0-1.037 0-4.148.537-2.49.428-4.49-3.753-5.482-5.896-1.56-3.363-1.871-6.8-1.757-8.58.193-1.492.76-3.465 2.593-5.36" />
                <path d="M37.845 18.09a4.5 4.5 0 0 1 2.716 5.755q-.049.133-.127.243a4.5 4.5 0 0 1 .88 5.801 4.5 4.5 0 0 1-1.055 1.166q.021.22.021.445a4.5 4.5 0 0 1-.54 2.14 4.5 4.5 0 1 1-5.108 7.341 4.5 4.5 0 0 1-7.093-4.988 4.5 4.5 0 0 1 0-8.987 4.5 4.5 0 0 1 4.501-5.999q.014-.101.05-.202a4.5 4.5 0 0 1 5.755-2.715m-1.983 21.307a2.5 2.5 0 1 0 2.578-4.153 1 1 0 0 1-.1-.042c-.665.46-1.46.746-2.318.792.167.47.258.978.258 1.506 0 .678-.15 1.32-.418 1.897m.16-12.39a4.5 4.5 0 0 1 3.49 1.977 2.5 2.5 0 0 0 .457-1.091 2.5 2.5 0 0 0-3.692-2.573 4.5 4.5 0 0 1-.255 1.686m-.283-3.648a4.5 4.5 0 0 1 2.943-.2 2.5 2.5 0 0 0-4.71-1.678l-.029.072a4.5 4.5 0 0 1 1.796 1.806M31.78 23a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5m-4 6a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5m5.5 2.5a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0m-1.5 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M7.565 8.001h1.133c2.84 0 5.514 1.277 7.466 2.972a12 12 0 0 1 1.716 1.832v-2.239a1 1 0 1 1 2 0v6.6a1 1 0 0 1-.38.785V18h-.068a.995.995 0 0 1-1.106-.002c-2.44-.044-4.892-.993-6.822-2.516-1.976-1.56-3.476-3.78-3.798-6.358zm9.746 7.91c-.354-1.091-1.196-2.332-2.458-3.428-1.36-1.18-3.08-2.079-4.884-2.376.483 1.462 1.473 2.779 2.774 3.806 1.333 1.051 2.947 1.76 4.568 1.999" />
                <path d="m37.968 9.144.182 1.118c.455 2.803-.377 5.648-1.738 7.846-1.338 2.162-3.334 3.92-5.415 4.258l-.987.16-.16-.986c-.4-2.465.142-5.11 1.364-7.31s3.175-4.036 5.667-4.767zm-1.694 2.71c-1.365.712-2.507 1.9-3.312 3.348-.824 1.484-1.266 3.19-1.241 4.83 1.02-.525 2.11-1.555 2.99-2.977.948-1.53 1.559-3.373 1.564-5.2" />
              </g>
            </svg>
          </span>
          <span className="store-loading-item store-loading-item-two">
            <Milk size={25} strokeWidth={1.8} />
          </span>
          <span className="store-loading-item store-loading-item-three">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M7.06462 17.3875c-1.12171-1.0266-1.88764-2.6924-2.03776-5.3835-.03076-.5516.42481-1.0056.97701-.9959 1.67513.0293 2.95796.144 3.93759.4328.41984-1.088 1.25764-2.1159 2.51244-3.0549.3233-.2419.7694-.2419 1.0926 0 1.2652.9467 2.1064 1.9832 2.5228 3.0816 1.0086-.339 2.3014-.4371 3.9296-.4605.5522-.0079 1.0051.4464.9744.9978-.1501 2.6911-.916 4.3569-2.0377 5.3835.5477.4079.8638 1.0926.7472 1.8329-.2773 1.7596-.7558 4.4692-1.5083 7.7795h-6.1761v2h5.7046c-.7519 3.0755-1.7226 6.556-2.959 10.2096-.5825 1.7229-2.9109 1.7229-3.4944 0-.4849-1.434-1.1804-3.6415-1.5765-5.0165h2.0832v-2H9.4607c-.9457-3.3913-1.6494-6.4694-2.1608-8.9998h3.8201v-2H7.292c-.2003-1.0849-.3562-2.0208-.4757-2.7604-.1166-.7403.1995-1.425.7472-1.8329Z" />
            </svg>
          </span>
          <div className="store-loading-bag">
            <span className="store-loading-bag-handle" />
            <div className="store-loading-bag-face">
              <img src={logo} alt="" className="store-loading-logo" />
              <span className="store-loading-bag-name">SRIMAN</span>
              <span className="store-loading-bag-caption">SMART STORE</span>
            </div>
          </div>
          <div className="store-loading-customer-hand">
            <svg viewBox="0 0 112 70" focusable="false">
              <path className="store-loading-sleeve" d="M111 24H81l-13 12h43z" />
              <path className="store-loading-skin" d="M82 36 64 28c-5-2-9 2-7 6l8 8-23-7c-5-1-8 4-4 7l24 15c5 3 12 4 18 2l15-6h16V31H92z" />
            </svg>
          </div>
          <span className="store-loading-ground" />
        </div>
      )}
      <p className="store-loading-brand">Sriman Smart Store</p>
      <p className="store-loading-label">{resolvedLabel}</p>
      <div className="store-loading-track" aria-hidden="true">
        <span />
      </div>
      <p className="store-loading-footnote">{resolvedFootnote}</p>
    </div>
  );
}
