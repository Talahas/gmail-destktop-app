// Minimaler DevTools-Client (Chrome DevTools Protocol) – per Pipe oder per WebSocket.
// Wird nur für das unsichtbar gestartete Anmelde-Profil benutzt, nie für Google-Seiten.

class CdpBase {
  constructor() { this.nextId = 0; this.pending = new Map(); this.closedReason = null; }
  handle(raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    const p = m.id && this.pending.get(m.id);
    if (p) {
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
    }
  }
  failAll(reason) {
    this.closedReason = this.closedReason || reason;
    for (const [, p] of this.pending) p.reject(new Error(reason));
    this.pending.clear();
  }
  send(method, params = {}, timeoutMs = 15000) {
    if (this.closedReason) return Promise.reject(new Error(this.closedReason));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.write(JSON.stringify({ id, method, params })); } catch (e) {
        this.pending.delete(id); reject(e); return;
      }
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`Zeitüberschreitung bei ${method}`)); }
      }, timeoutMs);
    });
  }
}

class CdpPipe extends CdpBase {
  constructor(child) {
    super();
    this.w = child.stdio[3];
    this.r = child.stdio[4];
    this.buf = Buffer.alloc(0);
    this.r.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      let i;
      while ((i = this.buf.indexOf(0)) >= 0) {
        const raw = this.buf.subarray(0, i).toString('utf8');
        this.buf = this.buf.subarray(i + 1);
        this.handle(raw);
      }
    });
    this.r.on('error', () => {});
    this.w.on('error', () => {});
  }
  write(text) { this.w.write(text + '\0'); }
  close() {}
}

class CdpSocket extends CdpBase {
  static connect(url, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const c = new CdpSocket();
      const ws = new WebSocket(url);
      const t = setTimeout(() => { try { ws.close(); } catch (e) { /* egal */ } reject(new Error('WebSocket-Zeitüberschreitung')); }, timeoutMs);
      ws.onopen = () => { clearTimeout(t); c.ws = ws; resolve(c); };
      ws.onerror = () => { clearTimeout(t); reject(new Error('WebSocket-Fehler')); };
      ws.onmessage = (ev) => c.handle(String(ev.data));
      ws.onclose = () => c.failAll('Verbindung geschlossen');
    });
  }
  write(text) { this.ws.send(text); }
  close() { try { this.ws.close(); } catch (e) { /* egal */ } }
}

module.exports = { CdpPipe, CdpSocket };
