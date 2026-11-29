"use client";

import * as React from "react";
import DOMPurify from "dompurify";

import { cn } from "@/lib/utils";
import { useAutoTranslate } from "@/hooks/use-auto-translate";

type Props = {
  content: string;
  className?: string;
  addAttrs?: string[];
};

export function TranslatedContent({ content, className, addAttrs }: Props) {
  const raw = String(content ?? "");
  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(raw);

  const translated = useAutoTranslate(raw, {
    contentType: looksLikeHtml ? "html" : "text",
  });

  const safe = React.useMemo(() => {
    if (!looksLikeHtml) return "";
    return DOMPurify.sanitize(translated, {
      USE_PROFILES: { html: true },
      ADD_ATTR: addAttrs,
    });
  }, [looksLikeHtml, translated, addAttrs]);

  if (!raw) return null;

  if (!looksLikeHtml) {
    return (
      <div className={cn("text-sm text-foreground whitespace-pre-wrap wrap-break-word", className)}>
        {translated}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "text-sm text-foreground wrap-break-word",
        "**:wrap-break-word [&_a]:text-primary [&_a]:underline",
        "[&_p]:m-0 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0",
        className
      )}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}
