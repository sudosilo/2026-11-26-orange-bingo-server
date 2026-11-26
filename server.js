const http = require("http");
const PORT = process.env.PORT || 3000;

let players = [];
let callerIndex = 0;
let called = [];
let winner = null;
let gameNumber = 1;
const clients = new Set();

function makeId() { return Math.random().toString(36).slice(2, 10); }

function makeCard() {
  const card = [];
  for (let col = 0; col < 5; col++) {
    const pool = [];
    for (let n = col * 15 + 1; n <= col * 15 + 15; n++) pool.push(n);
    for (let row = 0; row < 5; row++) {
      card[row * 5 + col] = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    }
  }
  card[12] = 0;
  return card;
}

function hasBingo(card) {
  const hit = card.map(n => n === 0 || called.includes(n));
  const lines = [];
  for (let i = 0; i < 5; i++) {
    lines.push([0, 1, 2, 3, 4].map(j => i * 5 + j));
    lines.push([0, 1, 2, 3, 4].map(j => j * 5 + i));
  }
  lines.push([0, 6, 12, 18, 24]);
  lines.push([4, 8, 12, 16, 20]);
  return lines.some(line => line.every(k => hit[k]));
}

function caller() { return players.length ? players[callerIndex % players.length] : null; }

function broadcast() {
  const c = caller();
  for (const client of clients) {
    const p = players.find(x => x.id === client.id);
    const data = {
      gameNumber, called, winner,
      caller: c ? c.name : null,
      players: players.map(x => x.name),
      youAreCaller: !!(c && p && c.id === p.id),
      card: p ? p.card : null
    };
    client.res.write("data: " + JSON.stringify(data) + "\n\n");
  }
}

function readBody(req) {
  return new Promise(resolve => {
    let raw = "";
    req.on("data", chunk => raw += chunk);
    req.on("end", () => { try { resolve(JSON.parse(raw || "{}")); } catch (e) { resolve({}); } });
  });
}

function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }
  if (req.method === "GET" && url.pathname === "/") return send(res, 200, { ok: true, game: "bingo" });
  if (req.method === "GET" && url.pathname === "/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "Access-Control-Allow-Origin": "*"
    });
    const client = { id: url.searchParams.get("id"), res };
    clients.add(client);
    broadcast();
    const ping = setInterval(() => res.write(": ping\n\n"), 20000);
    req.on("close", () => { clearInterval(ping); clients.delete(client); });
    return;
  }
  if (req.method === "POST") {
    const body = await readBody(req);
    if (url.pathname === "/join") {
      const player = { id: makeId(), name: String(body.name || "Player").slice(0, 20), card: makeCard() };
      players.push(player);
      broadcast();
      return send(res, 200, { id: player.id });
    }
    const p = players.find(x => x.id === body.id);
    if (!p) return send(res, 403, { error: "join first" });
    if (url.pathname === "/call") {
      if (caller().id !== p.id) return send(res, 403, { error: "not your turn to call" });
      if (winner || called.length >= 75) return send(res, 400, { error: "game over" });
      let n;
      do { n = Math.floor(Math.random() * 75) + 1; } while (called.includes(n));
      called.push(n);
      broadcast();
      return send(res, 200, { number: n });
    }
    if (url.pathname === "/bingo") {
      if (winner) return send(res, 400, { error: "already won by " + winner });
      if (!hasBingo(p.card)) return send(res, 200, { bingo: false });
      winner = p.name;
      broadcast();
      return send(res, 200, { bingo: true });
    }
    if (url.pathname === "/newgame") {
      if (caller().id !== p.id && !winner) return send(res, 403, { error: "only the caller can restart" });
      callerIndex = (callerIndex + 1) % players.length;
      called = [];
      winner = null;
      gameNumber++;
      players.forEach(x => { x.card = makeCard(); });
      broadcast();
      return send(res, 200, { ok: true });
    }
  }
  send(res, 404, { error: "not found" });
});

server.listen(PORT, () => console.log("bingo server on " + PORT));
