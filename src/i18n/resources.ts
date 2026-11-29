export type LanguageCode =
  | "en"
  | "es"
  | "fr"
  | "de"
  | "it"
  | "pt"
  | "ja"
  | "ko"
  | "zh-CN"
  | "ar"
  | "hi"
  | "ru";

export const DEFAULT_LANGUAGE: LanguageCode = "en";

export const LANGUAGES: ReadonlyArray<{ code: LanguageCode; label: string }> = [
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "it", label: "Italian" },
  { code: "pt", label: "Portuguese" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh-CN", label: "Chinese (Simplified)" },
  { code: "ar", label: "Arabic" },
  { code: "hi", label: "Hindi" },
  { code: "ru", label: "Russian" },
];

export const isLanguageCode = (value: unknown): value is LanguageCode => {
  if (typeof value !== "string") return false;
  return LANGUAGES.some((l) => l.code === value);
};

// Keep resources intentionally small at first; expand keys as you translate more UI.
export const resources = {
  en: {
    translation: {
      toolbar: {
        translate: "Translate",
        theme: "Theme",
        dark: "Dark",
        light: "Light",
        system: "System",
        searchPlaceholder: "Search channels, people, messages…",
        startTyping: "Start typing to search channels, people, and messages.",
        noResults: "No results.",
      },
    },
  },
  es: {
    translation: {
      toolbar: {
        translate: "Traducir",
        theme: "Tema",
        dark: "Oscuro",
        light: "Claro",
        system: "Sistema",
        searchPlaceholder: "Buscar canales, personas, mensajes…",
        startTyping: "Empieza a escribir para buscar canales, personas y mensajes.",
        noResults: "Sin resultados.",
      },
    },
  },
  fr: {
    translation: {
      toolbar: {
        translate: "Traduire",
        theme: "Thème",
        dark: "Sombre",
        light: "Clair",
        system: "Système",
        searchPlaceholder: "Rechercher des canaux, personnes, messages…",
        startTyping: "Commencez à taper pour rechercher des canaux, des personnes et des messages.",
        noResults: "Aucun résultat.",
      },
    },
  },
  de: {
    translation: {
      toolbar: {
        translate: "Übersetzen",
        theme: "Design",
        dark: "Dunkel",
        light: "Hell",
        system: "System",
        searchPlaceholder: "Kanäle, Personen, Nachrichten suchen…",
        startTyping: "Tippe, um Kanäle, Personen und Nachrichten zu durchsuchen.",
        noResults: "Keine Ergebnisse.",
      },
    },
  },
  it: {
    translation: {
      toolbar: {
        translate: "Traduci",
        theme: "Tema",
        dark: "Scuro",
        light: "Chiaro",
        system: "Sistema",
        searchPlaceholder: "Cerca canali, persone, messaggi…",
        startTyping: "Inizia a digitare per cercare canali, persone e messaggi.",
        noResults: "Nessun risultato.",
      },
    },
  },
  pt: {
    translation: {
      toolbar: {
        translate: "Traduzir",
        theme: "Tema",
        dark: "Escuro",
        light: "Claro",
        system: "Sistema",
        searchPlaceholder: "Pesquisar canais, pessoas, mensagens…",
        startTyping: "Comece a digitar para pesquisar canais, pessoas e mensagens.",
        noResults: "Nenhum resultado.",
      },
    },
  },
  ja: {
    translation: {
      toolbar: {
        translate: "翻訳",
        theme: "テーマ",
        dark: "ダーク",
        light: "ライト",
        system: "システム",
        searchPlaceholder: "チャンネル、メンバー、メッセージを検索…",
        startTyping: "入力してチャンネル、メンバー、メッセージを検索します。",
        noResults: "結果がありません。",
      },
    },
  },
  ko: {
    translation: {
      toolbar: {
        translate: "번역",
        theme: "테마",
        dark: "다크",
        light: "라이트",
        system: "시스템",
        searchPlaceholder: "채널, 사용자, 메시지 검색…",
        startTyping: "입력하여 채널, 사용자, 메시지를 검색하세요.",
        noResults: "결과가 없습니다.",
      },
    },
  },
  "zh-CN": {
    translation: {
      toolbar: {
        translate: "翻译",
        theme: "主题",
        dark: "深色",
        light: "浅色",
        system: "系统",
        searchPlaceholder: "搜索频道、用户、消息…",
        startTyping: "开始输入以搜索频道、用户和消息。",
        noResults: "没有结果。",
      },
    },
  },
  ar: {
    translation: {
      toolbar: {
        translate: "ترجمة",
        theme: "السمة",
        dark: "داكن",
        light: "فاتح",
        system: "النظام",
        searchPlaceholder: "ابحث عن القنوات، الأشخاص، الرسائل…",
        startTyping: "ابدأ بالكتابة للبحث عن القنوات والأشخاص والرسائل.",
        noResults: "لا توجد نتائج.",
      },
    },
  },
  hi: {
    translation: {
      toolbar: {
        translate: "अनुवाद",
        theme: "थीम",
        dark: "डार्क",
        light: "लाइट",
        system: "सिस्टम",
        searchPlaceholder: "चैनल, लोग, संदेश खोजें…",
        startTyping: "चैनल, लोग और संदेश खोजने के लिए टाइप करें।",
        noResults: "कोई परिणाम नहीं।",
      },
    },
  },
  ru: {
    translation: {
      toolbar: {
        translate: "Перевод",
        theme: "Тема",
        dark: "Тёмная",
        light: "Светлая",
        system: "Система",
        searchPlaceholder: "Поиск каналов, людей, сообщений…",
        startTyping: "Начните ввод, чтобы искать каналы, людей и сообщения.",
        noResults: "Нет результатов.",
      },
    },
  },
} as const;
