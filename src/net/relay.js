// Talks to the room relay over a WebSocket. The relay's rules (from Safari Sprint):
//   URL  <base>/room/<CODE>?role=host | guest
//   Relay -> host:  {"join": id}  {"leave": id}  {"from": id, "d": <guest message>}
//   Host -> relay:  {"to": id | null, "d": <message>}   (null = every guest)
//   Guest -> relay: any JSON; guests receive just the host's "d".
//   Close codes: 4001 host left, 4003 room full, 4004 room not found, 4009 code already taken.

const TIMEOUT = 8000;
const PING_MS = 20000; // keeps phone connections from idling out
const noop = () => {};
const fail = (code) => Object.assign(new Error(code), { code });
const REFUSALS = { 4009: 'taken', 4004: 'notfound', 4003: 'full' };

function connect(url, code, role) {
  const base = String(url).replace(/\/+$/, '');
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WebSocket(`${base}/room/${code}?role=${role}`); } catch { return reject(fail('unreachable')); }
    let settled = false;
    const stop = (err) => { if (settled) return; settled = true; clearTimeout(timer); try { ws.close(); } catch {} reject(err); };
    const timer = setTimeout(() => stop(fail('unreachable')), TIMEOUT);
    // A refusal arrives as a close right after open, so wait a beat before trusting the socket.
    ws.onopen = () => setTimeout(() => {
      if (settled || ws.readyState !== 1) return;
      settled = true; clearTimeout(timer); resolve(ws);
    }, 150);
    ws.onclose = (e) => stop(fail(REFUSALS[e.code] || 'unreachable'));
    ws.onerror = () => stop(fail('unreachable'));
  });
}

function keepAlive(ws) {
  const timer = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, PING_MS);
  ws.addEventListener('close', () => clearInterval(timer));
}

const parse = (data) => {
  if (typeof data !== 'string' || data === 'pong') return null;
  try { return JSON.parse(data); } catch { return null; }
};

export async function openHost(url, code) {
  const ws = await connect(url, code, 'host');
  keepAlive(ws);
  let onJoin = noop, onLeave = noop, onMessage = noop, onClose = noop, closedByUs = false;
  ws.onmessage = (e) => {
    const m = parse(e.data);
    if (!m || typeof m !== 'object') return;
    if ('join' in m) onJoin(String(m.join));
    else if ('leave' in m) onLeave(String(m.leave));
    else if ('from' in m) onMessage(String(m.from), m.d);
  };
  ws.onclose = () => { if (!closedByUs) onClose(); };
  return {
    onJoin: (fn) => { onJoin = fn; },
    onLeave: (fn) => { onLeave = fn; },
    onMessage: (fn) => { onMessage = fn; },
    onClose: (fn) => { onClose = fn; },
    send: (peerId, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify({ to: peerId, d: msg })); },
    close() { closedByUs = true; ws.close(); },
  };
}

export async function openGuest(url, code) {
  const ws = await connect(url, code, 'guest');
  keepAlive(ws);
  let onMessage = noop, onClose = noop, closedByUs = false;
  ws.onmessage = (e) => { const m = parse(e.data); if (m && typeof m === 'object') onMessage(m); };
  // `final` is true when the relay meant it (host left, full, not found): do not try again.
  ws.onclose = (e) => { if (!closedByUs) onClose(e.code === 4001 || e.code === 4003 || e.code === 4004); };
  return {
    onMessage: (fn) => { onMessage = fn; },
    onClose: (fn) => { onClose = fn; },
    send: (msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); },
    close() { closedByUs = true; ws.close(); },
  };
}
