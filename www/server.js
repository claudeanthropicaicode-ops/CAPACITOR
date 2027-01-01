const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const cors = require("cors");
const { WebSocketServer } = require("ws");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const DATA_FILE = path.join(__dirname, "messages.json");

function loadMessages() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (_) {}
  return [];
}

function saveMessages(list) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(list.slice(-500), null, 2), "utf8");
}

const messages = loadMessages();

app.get("/health", (req, res) => {
  res.json({ ok: true, clients: wss.clients.size, totalMessages: messages.length });
});

app.get("/messages", (req, res) => {
  res.json({ messages });
});

wss.on("connection", (ws) => {
  ws.send(JSON.stringify({ type: "history", messages }));

  ws.on("message", (raw) => {
    try {
      const data = JSON.parse(raw.toString());
      if (data.type === "chat" && data.sender && data.text) {
        const msg = {
          id: Date.now().toString() + "-" + Math.random().toString(36).slice(2, 7),
          sender: String(data.sender).trim().slice(0, 60),
          text: String(data.text).trim().slice(0, 2000),
          time: new Date().toISOString()
        };
        messages.push(msg);
        saveMessages(messages);

        const payload = JSON.stringify({ type: "chat", message: msg });
        for (const client of wss.clients) {
          if (client.readyState === 1) {
            client.send(payload);
          }
        }
      }
    } catch (_) {
      ws.send(JSON.stringify({ type: "error", message: "Invalid message format" }));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Chat server listening on http://0.0.0.0:${PORT}`);
});