"use client";

import * as React from "react";
import { useTranslation } from "react-i18next";

import type { LanguageCode } from "@/i18n/resources";
import { translate } from "@/lib/translate";

type ContentType = "text" | "html";

type Options = {
  contentType?: ContentType;
};

export function useAutoTranslate(input: string, options?: Options) {
  const { i18n } = useTranslation();
  const lang = (i18n.language || "en") as LanguageCode;
  const contentType = options?.contentType ?? "text";

  const [output, setOutput] = React.useState(input);

  React.useEffect(() => {
    const controller = new AbortController();

    const raw = String(input ?? "");
    if (!raw.trim()) {
      setOutput(raw);
      return;
    }

    if (lang === "en") {
      setOutput(raw);
      return;
    }

    void (async () => {
      try {
        const translated = await translate(raw, lang, { contentType, signal: controller.signal });
        if (controller.signal.aborted) return;
        setOutput(translated);
      } catch {
        // ignore
      }
    })();

    return () => {
      controller.abort();
    };
  }, [input, lang, contentType]);

  return output;
}
