import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.ts";

const env = {
  RATE_LIMIT_SECONDS: "0.125",
  RATE_LIMIT_MAX_QUEUE: "1",
  SSE_TOKENS_PER_SEC: "1000",
  NVAPI_KEY: "test",
};
const valid = { context: "Test", question: "Hello?" };

function post(ip, body = valid) {
  return worker.fetch(new Request("https://example.org/chat", {
    method: "POST",
    headers: { "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  }), env);
}

test("invalid payloads do not consume slots or call NIM", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("data: ok\n\n"));
  for (const body of [null, {}, { ...valid, question: " " }, { ...valid, context: {} },
    { ...valid, model: [] }]) {
    assert.equal((await post("invalid", body)).status, 400);
  }
  assert.equal(upstream.mock.callCount(), 0);
  assert.equal(await (await post("invalid")).text(), "data: ok\n\ndata: [DONE]\n\n");
});

test("queues before calling NIM, rejects overflow and isolates clients", async (t) => {
  const starts = [];
  t.mock.method(globalThis, "fetch", async () => {
    starts.push(Date.now());
    return new Response("data: ok\n\n");
  });
  const first = await post("a");
  const queued = await post("a");
  const result = queued.text();
  await first.text();
  assert.equal((await post("a")).status, 429);
  assert.equal(starts.length, 1);
  await (await post("b")).text();
  assert.equal(starts.length, 2);
  assert.match(await result, /^event: queued\ndata: .*\n\ndata: ok/);
  assert.equal(starts.length, 3);
  assert.ok(starts[2] - starts[0] >= 120);
});

test("preserves split UTF-8 events and emits one completion marker", async (t) => {
  const event = 'data: {"choices":[{"delta":{"content":"你好"}}]}';
  const bytes = new TextEncoder().encode(event + "\r\n\r\ndata: [DONE]\r\n\r\n");
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  })));
  assert.equal(await (await post("split")).text(), event + "\n\ndata: [DONE]\n\n");
});

test("upstream errors use HTTP before streaming and SSE after queueing", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  assert.equal((await post("errors")).status, 502);
  const output = await (await post("errors")).text();
  assert.match(output, /event: queued.*event: error.*NIM HTTP 503/s);
  assert.doesNotMatch(output, /\[DONE\]/);
});

test("cancelling a queued stream skips the upstream request", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("data: ok\n\n"));
  await (await post("cancel")).text();
  const reader = (await post("cancel")).body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /^event: queued/);
  await reader.cancel();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(upstream.mock.callCount(), 1);
});
