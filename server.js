const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
// فعّلها عند التشغيل خلف Cloudflare لتقييد الدخول للعراق فقط: IRAQ_ONLY=1
const IRAQ_ONLY = process.env.IRAQ_ONLY === '1';

const html = fs.readFileSync(path.join(__dirname, 'index.html'));

const server = http.createServer((req, res) => {
  if (IRAQ_ONLY && req.headers['cf-ipcountry'] !== 'IQ') {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('هذا الموقع مخصص للعراقيين فقط');
  }
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

let waiting = null;          // مستخدم ينتظر شخصًا آخر
const partners = new Map();  // ws -> ws

const send = (ws, obj) => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
};

function unpair(ws, notify) {
  const other = partners.get(ws);
  if (other) {
    partners.delete(other);
    partners.delete(ws);
    if (notify) send(other, { type: 'partner-left' });
  }
  if (waiting === ws) waiting = null;
}

function find(ws) {
  unpair(ws, true);
  if (waiting && waiting !== ws && waiting.readyState === 1) {
    const other = waiting;
    waiting = null;
    partners.set(ws, other);
    partners.set(other, ws);
    send(other, { type: 'matched', initiator: true });
    send(ws, { type: 'matched', initiator: false });
  } else {
    waiting = ws;
    send(ws, { type: 'waiting' });
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'find':
        find(ws);
        break;
      case 'signal': {
        // نمرر فقط بيانات الاتصال (SDP/ICE) ولا نحفظها
        const p = partners.get(ws);
        if (p) send(p, { type: 'signal', data: msg.data });
        break;
      }
      case 'connected':
        // الاتصال المباشر تم، نفك الربط بدون إشعار الطرف الآخر
        unpair(ws, false);
        break;
      case 'leave':
        unpair(ws, true);
        break;
    }
  });
  ws.on('close', () => unpair(ws, true));
});

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
