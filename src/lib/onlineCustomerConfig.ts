export interface OnlineCustomerConfig {
  onlineCustomerIdNumberLength: number;
  onlineCustomerIdPrefix: string;
  onlineCustomerIdSeparator: string;
  onlineCustomerIdStartingNumber: number;
  onlineOrderIdIncludeDate: boolean;
  onlineOrderIdNumberLength: number;
  onlineOrderIdSeparator: string;
  onlineOrderIdPrefix: string;
  onlineOrderIdDateFormat: string;
  onlineOrderIdStartingNumber: number;
}

export const DEFAULT_ONLINE_CUSTOMER_CONFIG: OnlineCustomerConfig = {
  onlineCustomerIdNumberLength: 7,
  onlineCustomerIdPrefix: "ONCUS",
  onlineCustomerIdSeparator: "",
  onlineCustomerIdStartingNumber: 1,
  onlineOrderIdIncludeDate: true,
  onlineOrderIdNumberLength: 5,
  onlineOrderIdSeparator: "-",
  onlineOrderIdPrefix: "ORD",
  onlineOrderIdDateFormat: "DDMMYYYY",
  onlineOrderIdStartingNumber: 1,
};

export function normalizeOnlineCustomerConfig(
  value: unknown,
): OnlineCustomerConfig {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const customerFormat = source["customerIdFormat"] && typeof source["customerIdFormat"] === "object"
    ? source["customerIdFormat"] as Record<string, unknown>
    : {};
  const orderFormat = source["orderIdFormat"] && typeof source["orderIdFormat"] === "object"
    ? source["orderIdFormat"] as Record<string, unknown>
    : {};
  const isLegacyFlatConfig = Object.hasOwn(source, "onlineCustomerIdNumberLength") ||
    Object.hasOwn(source, "onlineOrderIdNumberLength");
  const numberLength = (container: Record<string, unknown>, key: string, fallback: number) => {
    const parsed = Number(container[key]);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 12) return fallback;
    return parsed;
  };
  const startNumber = (container: Record<string, unknown>, fallback: number) => {
    const parsed = Number(container["startingNumber"]);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  };
  const text = (container: Record<string, unknown>, key: string, fallback: string) => {
    const candidate = container[key];
    return typeof candidate === "string" ? candidate : fallback;
  };
  const rawCustomerPrefix = text(
    customerFormat,
    "prefix",
    text(source, "onlineCustomerIdPrefix", DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineCustomerIdPrefix),
  ).trim();
  const rawCustomerSeparator = text(
    customerFormat,
    "separator",
    text(source, "onlineCustomerIdSeparator", DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineCustomerIdSeparator),
  );
  const rawOrderPrefix = text(
    orderFormat,
    "prefix",
    isLegacyFlatConfig ? "" : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdPrefix,
  ).trim();
  const rawOrderDateFormat = text(
    orderFormat,
    "dateFormat",
    isLegacyFlatConfig ? "YYYYMMDD" : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdDateFormat,
  ).toUpperCase();
  const rawOrderSeparator = text(
    orderFormat,
    "separator",
    text(source, "onlineOrderIdSeparator", DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdSeparator),
  );

  return {
    onlineCustomerIdNumberLength: numberLength(
      customerFormat,
      "numberLength",
      numberLength(source, "onlineCustomerIdNumberLength", DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineCustomerIdNumberLength),
    ),
    onlineCustomerIdPrefix: /^[A-Z][A-Z0-9]{0,11}$/i.test(rawCustomerPrefix)
      ? rawCustomerPrefix
      : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineCustomerIdPrefix,
    onlineCustomerIdSeparator: ["", "_", "-"].includes(rawCustomerSeparator)
      ? rawCustomerSeparator
      : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineCustomerIdSeparator,
    onlineCustomerIdStartingNumber: startNumber(
      customerFormat,
      DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineCustomerIdStartingNumber,
    ),
    onlineOrderIdIncludeDate:
      typeof orderFormat["includeDate"] === "boolean"
        ? orderFormat["includeDate"]
        : typeof source["onlineOrderIdIncludeDate"] === "boolean"
          ? source["onlineOrderIdIncludeDate"]
          : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdIncludeDate,
    onlineOrderIdNumberLength: Math.max(
      5,
      numberLength(
        orderFormat,
        "numberLength",
        numberLength(source, "onlineOrderIdNumberLength", DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdNumberLength),
      ),
    ),
    onlineOrderIdSeparator: ["", "_", "-"].includes(rawOrderSeparator)
      ? rawOrderSeparator
      : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdSeparator,
    onlineOrderIdPrefix: /^[A-Z][A-Z0-9]{0,11}$/i.test(rawOrderPrefix) || rawOrderPrefix === ""
      ? rawOrderPrefix
      : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdPrefix,
    onlineOrderIdDateFormat: /^(?:DDMMYYYY|YYYYMMDD|DD-MM-YYYY|YYYY-MM-DD)$/.test(rawOrderDateFormat)
      ? rawOrderDateFormat
      : DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdDateFormat,
    onlineOrderIdStartingNumber: startNumber(
      orderFormat,
      DEFAULT_ONLINE_CUSTOMER_CONFIG.onlineOrderIdStartingNumber,
    ),
  };
}

export function formatOnlineCustomerId(
  sequence: number,
  config: OnlineCustomerConfig,
): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error("Customer ID sequence must be a positive safe integer.");
  }
  return `${config.onlineCustomerIdPrefix}${config.onlineCustomerIdSeparator}${String(sequence).padStart(config.onlineCustomerIdNumberLength, "0")}`;
}

export function formatOnlineOrderId(
  sequence: number,
  config: OnlineCustomerConfig,
  now = new Date(),
): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error("Order ID sequence must be a positive safe integer.");
  }
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  const date = formatOnlineOrderDate(now, config, part);
  const number = String(sequence).padStart(config.onlineOrderIdNumberLength, "0");
  const partsOfId = [
    ...(config.onlineOrderIdPrefix ? [config.onlineOrderIdPrefix] : []),
    ...(config.onlineOrderIdIncludeDate ? [date] : []),
    number,
  ];
  return partsOfId.join(config.onlineOrderIdSeparator);
}

export function getOnlineOrderDateKey(
  now: Date,
  config: OnlineCustomerConfig,
): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return formatOnlineOrderDate(now, config, part);
}

function formatOnlineOrderDate(
  _now: Date,
  config: OnlineCustomerConfig,
  part: (type: Intl.DateTimeFormatPartTypes) => string,
): string {
  const dateParts = { DD: part("day"), MM: part("month"), YYYY: part("year") };
  return config.onlineOrderIdDateFormat.replace(
    /YYYY|DD|MM/g,
    (token) => dateParts[token as keyof typeof dateParts],
  );
}

export function isFormattedOnlineOrderId(
  value: string,
  config: OnlineCustomerConfig,
): boolean {
  const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const datePattern = config.onlineOrderIdDateFormat
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/YYYY|DD|MM/g, (token) => `\\d{${token.length}}`);
  const segments = [
    ...(config.onlineOrderIdPrefix ? [escapeRegex(config.onlineOrderIdPrefix)] : []),
    ...(config.onlineOrderIdIncludeDate ? [datePattern] : []),
    `\\d{${config.onlineOrderIdNumberLength},}`,
  ];
  return new RegExp(`^${segments.join(escapeRegex(config.onlineOrderIdSeparator))}$`).test(value);
}
