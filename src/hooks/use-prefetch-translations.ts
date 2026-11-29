"use client";

import * as React from "react";
import { useTranslation } from "react-i18next";

import type { LanguageCode } from "@/i18n/resources";
import { getCachedTranslation, translate } from "@/lib/translate";

type ContentType = "text" | "html";

export type PrefetchItem = {
  text: string;
  contentType?: ContentType;
};

type Options = {
  limit?: number;
};

export function usePrefetchTranslations(depKey: string, items: PrefetchItem[], options?: Options) {
  const { i18n } = useTranslation();
  const lang = (i18n.language || "en") as LanguageCode;
  const limit = options?.limit ?? 25;

  React.useEffect(() => {
    if (lang === "en") return;

    const controller = new AbortController();

    const filtered = (items ?? [])
      .filter((i) => String(i.text ?? "").trim())
      .slice(-limit);

    for (const item of filtered) {
      const text = String(item.text ?? "");
      const contentType = item.contentType ?? "text";
      const cached = getCachedTranslation(text, lang, contentType);
      if (cached) continue;
      void translate(text, lang, { contentType, signal: controller.signal });
    }

    return () => {
      controller.abort();
    };
  }, [depKey, lang, limit, items]);
}
