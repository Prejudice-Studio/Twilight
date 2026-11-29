import messages from "@/copy.json";

export type Locale = "zh-CN";
export type MessageParams = Record<string, string | number | null | undefined>;

type DotKeys<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${DotKeys<T[K]>}`;
}[keyof T & string];

type MessageCatalog = typeof messages;
export type MessageKey = DotKeys<MessageCatalog>;

function lookup(catalog: unknown, key: string): unknown {
  let current = catalog;
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object" || !(part in current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function format(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = params[name];
    return value == null ? "" : String(value);
  });
}

export function translate(key: MessageKey, params?: MessageParams): string {
  const value = lookup(messages, key);
  return format(typeof value === "string" ? value : key, params);
}

// Product copy has one fixed Simplified Chinese locale; no locale state or
// language-selection mechanism is exposed to the WebUI.
export function useCopy() {
  return { locale: "zh-CN" as const, t: translate };
}
