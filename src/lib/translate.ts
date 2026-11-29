import type { LanguageCode } from "@/i18n/resources";

type ContentType = "text" | "html";

type TranslateOptions = {
  contentType?: ContentType;
  signal?: AbortSignal;
};

const memCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

const MAX_CONCURRENT = 3;
let active = 0;
const waiters: Array<() => void> = [];

const acquire = async (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

  if (active < MAX_CONCURRENT) {
    active += 1;
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };

    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    if (signal) signal.addEventListener("abort", onAbort, { once: true });

    waiters.push(() => {
      cleanup();
      active += 1;
      resolve();
    });
  });
};

const release = () => {
  active = Math.max(0, active - 1);
  const next = waiters.shift();
  if (next) next();
};

const hashString = (input: string) => {
  // djb2
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  // unsigned
  return (hash >>> 0).toString(16);
};

const cacheKey = (text: string, lang: LanguageCode, contentType: ContentType) =>
  `tr:v1:${lang}:${contentType}:${hashString(text)}`;

export const getCachedTranslation = (
  text: string,
  lang: LanguageCode,
  contentType: ContentType
) => {
  const normalized = String(text ?? "");
  const key = cacheKey(normalized, lang, contentType);
  const memHit = memCache.get(key);
  if (memHit) return memHit;

  if (typeof window !== "undefined") {
    const lsHit = safeGetLocalStorage(key);
    if (lsHit) {
      memCache.set(key, lsHit);
      return lsHit;
    }
  }

  return null;
};

export const setCachedTranslation = (
  text: string,
  lang: LanguageCode,
  contentType: ContentType,
  translated: string
) => {
  const normalized = String(text ?? "");
  const key = cacheKey(normalized, lang, contentType);
  memCache.set(key, translated);
  if (typeof window !== "undefined") safeSetLocalStorage(key, translated);
};

const safeGetLocalStorage = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeSetLocalStorage = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
};

export async function translate(text: string, lang: LanguageCode, options?: TranslateOptions) {
  const contentType = options?.contentType ?? "text";
  const signal = options?.signal;

  const normalized = String(text ?? "");
  if (!normalized.trim()) return normalized;
  if (lang === "en") return normalized;

  const key = cacheKey(normalized, lang, contentType);
  const cached = getCachedTranslation(normalized, lang, contentType);
  if (cached) return cached;

  const inflightHit = inFlight.get(key);
  if (inflightHit) return inflightHit;

  const promise = (async () => {
    try {
      await acquire(signal);

      const res = await fetch("/api/ai/translate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: normalized.slice(0, 8000),
          targetLang: lang,
          contentType,
        }),
        signal,
      }).catch(() => null);

      if (!res || !res.ok) return normalized;

      const data = (await res.json().catch(() => null)) as { translated?: string } | null;
      const translated = String(data?.translated ?? "").trim();
      const finalText = translated || normalized;
      setCachedTranslation(normalized, lang, contentType, finalText);
      return finalText;
    } finally {
      release();
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}
