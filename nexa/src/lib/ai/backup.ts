import { BACKUP_SYSTEM_PROMPT } from "@/features/ai/backup-ai";

/**
 * The free backup AI, called with plain fetch through each provider's OpenAI-compatible chat endpoint (no new dependency).
 * Gemini answers first when GEMINI_API_KEY is set (owner's choice, 3 Dec 2026, in place of Groq). Groq is asked only when
 * Gemini has no key or its call fails (key rejected, free quota used up), so the backup does not go quiet because of one
 * provider.
 */

type Provider = {
  label: string;
  endpoint: string;
  key: string;
  model: string;
  /** How long to wait before giving up and asking the next provider. */
  timeoutMs: number;
  /** Provider-specific request fields. */
  extra: Record<string, unknown>;
};

/** The providers with a key, in the order they are asked. */
function providers(): Provider[] {
  const list: Provider[] = [];
  const gemini = process.env.GEMINI_API_KEY?.trim();
  if (gemini) {
    list.push({
      label: "Gemini (Google)",
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: gemini,
      // Override with GEMINI_MODEL. Flash-Lite, the stable id Google's models page recommends for new projects, with no
      // shutdown date announced (deprecations page, 3 Dec 2026). gemini-3.8-flash was tried first: on the free tier it timed
      // out or answered 503 "high demand", so every backup answer ended up coming from Groq.
      model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
      // A busy Gemini should hand over to Groq quickly rather than keep the person waiting.
      timeoutMs: 8_000,
      // Thinking tokens count against max_tokens, so allow more room than the short answer needs.
      extra: { reasoning_effort: "low", max_tokens: 2048 },
    });
  }
  const groq = process.env.GROQ_API_KEY?.trim();
  if (groq) {
    const model = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
    list.push({
      label: "Groq",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      key: groq,
      model,
      // Last in line, so it gets the longer wait.
      timeoutMs: 20_000,
      // The gpt-oss models think before answering; a short question does not need much of it.
      extra: { max_tokens: 1024, ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}) },
    });
  }
  return list;
}

export function isBackupConfigured(): boolean {
  return providers().length > 0;
}

/** Who answers in the fallback, first choice first, for the settings page; null when no backup key is set. */
export function backupProviderLabel(): string | null {
  const labels = providers().map((p) => p.label);
  return labels.length ? labels.join(" แล้วค่อย ") : null;
}

/** One call to one provider; null on any failure, with the reason in the server log only. */
async function ask(p: Provider, question: string): Promise<string | null> {
  try {
    const res = await fetch(p.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        messages: [
          { role: "system", content: BACKUP_SYSTEM_PROMPT },
          { role: "user", content: question },
        ],
        temperature: 0.3,
        ...p.extra,
      }),
      signal: AbortSignal.timeout(p.timeoutMs),
    });
    if (!res.ok) {
      console.error(`[ai/backup] ${p.label} answered`, res.status, (await res.text().catch(() => "")).slice(0, 300));
      return null;
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text ? text : null;
  } catch (e) {
    console.error(`[ai/backup] ${p.label} call failed:`, e instanceof Error ? e.message : String(e));
    return null;
  }
}

/**
 * One question in, one answer out, from the first provider that answers; null when none does, so the caller can fall back
 * to the quick buttons without a second error path.
 */
export async function askBackup(question: string): Promise<string | null> {
  for (const p of providers()) {
    const answer = await ask(p, question);
    if (answer) return answer;
  }
  return null;
}
