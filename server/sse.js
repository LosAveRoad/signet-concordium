export class SseHub {
  constructor() {
    this.clients = new Set();
    this.recentEvents = [];
    this.heartbeatTimer = setInterval(() => {
      this.broadcast("heartbeat", { ts: new Date().toISOString(), clients: this.clients.size });
    }, 20_000);
    this.heartbeatTimer.unref?.();
  }

  subscribe(req, res) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`retry: 3000\n`);
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        ts: new Date().toISOString(),
        recentEvents: this.recentEvents.slice(-12),
      })}\n\n`
    );

    this.clients.add(res);
    req.on("close", () => {
      this.clients.delete(res);
    });
  }

  broadcast(event, data) {
    const envelope = {
      id: `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      event,
      ts: new Date().toISOString(),
      data,
    };
    if (event !== "heartbeat") {
      this.recentEvents.push(envelope);
      if (this.recentEvents.length > 40) {
        this.recentEvents.shift();
      }
    }
    const wire = `event: ${event}\ndata: ${JSON.stringify(envelope)}\n\n`;
    for (const res of this.clients) {
      try {
        res.write(wire);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  close() {
    clearInterval(this.heartbeatTimer);
    for (const res of this.clients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }
}
