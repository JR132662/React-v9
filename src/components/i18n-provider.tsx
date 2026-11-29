"use client";

import * as React from "react";
import { I18nextProvider } from "react-i18next";

import i18n, { initI18n } from "@/i18n/init";
import { DEFAULT_LANGUAGE, isLanguageCode } from "@/i18n/resources";

const LANGUAGE_STORAGE_KEY = "language";

export function I18nProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // Ensure i18n is initialized once on the client.
  initI18n();

  React.useEffect(() => {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    const lang = isLanguageCode(stored) ? stored : DEFAULT_LANGUAGE;

    if (i18n.language !== lang) {
      void i18n.changeLanguage(lang);
    }

    document.documentElement.lang = lang;
  }, []);

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
