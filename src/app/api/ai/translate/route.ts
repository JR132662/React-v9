import { NextResponse } from "next/server";
import OpenAI from "openai";
import { isAuthenticatedNextjs } from "@convex-dev/auth/nextjs/server";
import { isLanguageCode } from "@/i18n/resources";

export const runtime = "nodejs";

// Created per request: a module-level client throws at build time when OPENAI_API_KEY is unset (e.g. Vercel previews).
const getClient = () => new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

type Payload = {
  text?: unknown;
  targetLang?: unknown;
  contentType?: unknown; // "text" | "html"
};

const MAX_TEXT_CHARS = 8000;

export async function POST(req: Request) {
  try {
    if (!(await isAuthenticatedNextjs())) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        { error: "Missing OPENAI_API_KEY" },
        { status: 500 }
      );
    }

    const body = (await req.json().catch(() => null)) as Payload | null;
    const text = typeof body?.text === "string" ? body.text : "";
    const targetLang = typeof body?.targetLang === "string" ? body.targetLang : "";
    const contentType = body?.contentType === "html" ? "html" : "text";

    if (!text.trim()) {
      return NextResponse.json({ translated: "" });
    }

    if (!targetLang.trim()) {
      return NextResponse.json({ error: "Missing targetLang" }, { status: 400 });
    }

    if (!isLanguageCode(targetLang)) {
      return NextResponse.json({ error: "Unsupported targetLang" }, { status: 400 });
    }

    // English selected -> no-op.
    if (targetLang === "en") {
      return NextResponse.json({ translated: text });
    }

    const clipped = text.slice(0, MAX_TEXT_CHARS);
    const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

    const system =
      contentType === "html"
        ? "You are a translation engine. Translate the user input into the target language specified by BCP-47 code. The input contains HTML. Preserve ALL tags, attributes, whitespace structure, and non-text tokens exactly. Only translate human-readable text content. Return ONLY the translated HTML, no explanations."
        : "You are a translation engine. Translate the user input into the target language specified by BCP-47 code. Return ONLY the translated text, no explanations.";

    const completion = await getClient().chat.completions.create({
      model,
      temperature: 0,
      max_tokens: 1200,
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: `targetLang: ${targetLang}\n\ninput:\n${clipped}`,
        },
      ],
    });

    const translated = completion.choices[0]?.message?.content?.trim() ?? "";
    return NextResponse.json({ translated: translated || text });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
