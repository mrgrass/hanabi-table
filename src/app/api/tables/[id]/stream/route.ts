import { bus } from "@/table/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const enc = new TextEncoder();
  const ev = "table:" + id;
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (s: string) => { try { controller.enqueue(enc.encode(s)); } catch { cleanup(); } };
      const onChange = () => send("data: update\n\n");
      const hb = setInterval(() => send(": hb\n\n"), 15000);
      bus().on(ev, onChange);
      cleanup = () => { clearInterval(hb); bus().off(ev, onChange); try { controller.close(); } catch {} };
      req.signal.addEventListener("abort", cleanup);
      send("data: hello\n\n");
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" } });
}
