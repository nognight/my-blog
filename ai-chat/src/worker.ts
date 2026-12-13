import { CHAT_PAGE_HTML } from "./chat_page.ts";

const DEFAULT_BASE_URL = "https://integrate.api.nvidia.com";
const DEFAULT_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";

const SYSTEM_PROMPT =
  "You are a precise assistant. Answer the user's question using ONLY the " +
  "information provided in the CONTEXT section. If the CONTEXT does not " +
  "contain the answer, say that you don't know. Never invent facts, and " +
  "answer in the same language as the question.";

interface ChatRequestBody {
  context?: unknown;
  question?: unknown;
  model?: unknown;
  max_tokens?: unknown;
  temperature?: unknown;
  top_p?: unknown;
  reasoning_budget?: unknown;
}

interface NimOptions {
  model: string;
  maxTokens: number;
  temperature: number;
  topP: number;
  reasoningBudget: number | null;
}

type ChatMessage = { role: string; content: string };

function buildMessages(context: string, question: string): ChatMessage[] {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `CONTEXT:\n${context}\n\nQUESTION:\n${question}` },
  ];
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "string" && typeof value !== "number") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const DEFAULT_TOKENS_PER_SEC = 10;

// Rough token estimate: CJK chars ≈ 1 token each, other chars ≈ 4 per token.
function estimateTokens(text: string): number {
  const cjk = text.match(/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g)?.length ?? 0;
  return cjk + Math.ceil((text.length - cjk) / 4);
}

function sseContentTokens(event: string): number {
  let tokens = 0;
  for (const line of event.split("\n")) {
    if (!line.startsWith("data:")) continue;
    try {
      const delta = JSON.parse(line.slice(5))?.choices?.[0]?.delta;
      if (typeof delta?.content === "string") tokens += estimateTokens(delta.content);
      if (typeof delta?.reasoning_content === "string") {
        tokens += estimateTokens(delta.reasoning_content);
      }
    } catch {
      // Forward non-JSON events without pacing.
    }
  }
  return tokens;
}

class RateLimiter {
  private readonly intervalSec: number;
  private readonly maxQueue: number;
  private readonly nextSlot = new Map<string, number>();
  private nextCleanup = 0;

  constructor(intervalSec = 5, maxQueue = 5) {
    this.intervalSec = intervalSec;
    this.maxQueue = maxQueue;
  }

  // Reserves the next slot for `ip`. Returns seconds to wait (0 = run now),
  // or null when the queue is full (caller replies 429).
  acquire(ip: string): number | null {
    const now = Date.now() / 1000;
    if (now >= this.nextCleanup) {
      for (const [key, expires] of this.nextSlot) {
        if (expires <= now) this.nextSlot.delete(key);
      }
      this.nextCleanup = now + 60;
    }
    // Only future starts occupy the queue, regardless of stream duration.
    const slot = Math.max(now, this.nextSlot.get(ip) ?? 0);
    if (slot - now > this.intervalSec * this.maxQueue) return null;
    this.nextSlot.set(ip, slot + this.intervalSec);
    return slot - now;
  }
}

let limiter: RateLimiter | null = null;
function getLimiter(env: Env): RateLimiter {
  if (!limiter) {
    limiter = new RateLimiter(
      Number(env.RATE_LIMIT_SECONDS ?? 5),
      Number(env.RATE_LIMIT_MAX_QUEUE ?? 5),
    );
  }
  return limiter;
}

function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders(), ...extraHeaders },
  });
}

async function fetchNim(
  env: Env,
  messages: ChatMessage[],
  opts: NimOptions,
): Promise<Response> {
  const url = `${env.NIM_BASE_URL ?? DEFAULT_BASE_URL}/v1/chat/completions`;
  const payload: Record<string, unknown> = {
    model: opts.model,
    messages,
    max_tokens: opts.maxTokens,
    temperature: opts.temperature,
    top_p: opts.topP,
    parallel_tool_calls: true,
    seed: 42,
    stream: true,
    chat_template_kwargs: { enable_thinking: true },
  };
  if (opts.reasoningBudget != null) payload.reasoning_budget = opts.reasoningBudget;

  return fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.NVAPI_KEY}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(300_000),
  });
}

async function openStream(env: Env, messages: ChatMessage[], opts: NimOptions) {
  const response = await fetchNim(env, messages, opts);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`NIM HTTP ${response.status}`);
  }
  if (!response.body) throw new Error("NIM returned an empty body");
  return response.body;
}

async function forwardEvents(
  body: ReadableStream<Uint8Array>,
  writer: WritableStreamDefaultWriter<Uint8Array>,
  tokensPerSec: number,
): Promise<void> {
  const reader = body.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffer = "";
  let nextWriteAt = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = done ? "" : events.pop()!;
      for (const raw of events) {
        const event = raw.replaceAll("\r\n", "\n");
        if (!event) continue;
        if (/^data:\s*\[DONE\]\s*$/m.test(event)) return;
        const wait = nextWriteAt - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        await writer.write(encoder.encode(event + "\n\n"));
        nextWriteAt = Date.now() + (sseContentTokens(event) / tokensPerSec) * 1000;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function handleChat(request: Request, env: Env): Promise<Response> {
  let body: ChatRequestBody;
  try {
    body = await request.json<ChatRequestBody>();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  if (typeof body?.context !== "string" || typeof body.question !== "string") {
    return jsonResponse({ error: "context and question must be strings" }, 400);
  }
  if (body.model != null && typeof body.model !== "string") {
    return jsonResponse({ error: "model must be a string" }, 400);
  }
  const context = body.context.trim();
  const question = body.question.trim();
  if (!context || !question) {
    return jsonResponse({ error: "context and question are required" }, 400);
  }

  const ip = clientIp(request);
  const delay = getLimiter(env).acquire(ip);
  if (delay === null) {
    return jsonResponse(
      { error: "Rate limited: too many queued messages for this IP. Try again later." },
      429,
    );
  }

  const messages = buildMessages(context, question);
  const opts: NimOptions = {
    model: String(body.model ?? env.NIM_MODEL ?? DEFAULT_MODEL),
    maxTokens: clampNum(body.max_tokens, 1, 16384, clampNum(env.NIM_MAX_TOKENS, 1, 16384, 16384)),
    temperature: clampNum(body.temperature, 0, 2, 1.0),
    topP: clampNum(body.top_p, 0, 1, 0.95),
    reasoningBudget:
      body.reasoning_budget == null ? null : clampNum(body.reasoning_budget, 0, 16384, 4096),
  };

  // Preserve HTTP errors when we haven't already sent a queued event.
  let upstream: ReadableStream<Uint8Array> | undefined;
  if (delay === 0) {
    try {
      upstream = await openStream(env, messages, opts);
    } catch (err) {
      return jsonResponse({ error: (err as Error).message }, 502);
    }
  }

  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array>();
  const writer = writable.getWriter();

  (async () => {
    try {
      if (delay > 0) {
        await writer.write(
          encoder.encode(`event: queued\ndata: ${JSON.stringify({ wait_seconds: delay })}\n\n`),
        );
        await Promise.race([
          new Promise((resolve) => setTimeout(resolve, delay * 1000)),
          writer.closed,
        ]);
      }
      const body = upstream ?? await openStream(env, messages, opts);
      const tokensPerSec = clampNum(env.SSE_TOKENS_PER_SEC, 0.1, 1000, DEFAULT_TOKENS_PER_SEC);
      await forwardEvents(body, writer, tokensPerSec);
      await writer.write(encoder.encode("data: [DONE]\n\n"));
    } catch (err) {
      try {
        await writer.write(
          encoder.encode(
            `event: error\ndata: ${JSON.stringify({ message: String((err as Error)?.message ?? err) })}\n\n`,
          ),
        );
      } catch {}
    } finally {
      try {
        await writer.close();
      } catch {}
    }
  })();

  return new Response(readable, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-accel-buffering": "no",
      ...corsHeaders(),
    },
  });
}

function handleHealth(env: Env): Response {
  return jsonResponse(
    {
      status: "ok",
      model: env.NIM_MODEL ?? DEFAULT_MODEL,
      api_key_configured: Boolean(env.NVAPI_KEY),
    },
    200,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(CHAT_PAGE_HTML, {
        headers: { "content-type": "text/html; charset=utf-8", ...corsHeaders() },
      });
    }
    if (url.pathname === "/health") return handleHealth(env);
    if (url.pathname === "/chat" && request.method === "POST") {
      return handleChat(request, env);
    }
    return new Response("Not found", { status: 404, headers: corsHeaders() });
  },
} satisfies ExportedHandler<Env>;