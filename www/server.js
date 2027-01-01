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
// خريطة لتخزين المستخدمين المتصلين: Map<username, WebSocket>
const onlineUsers = new Map();

function broadcast(payload, excludeWs = null) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client !== excludeWs) {
      client.send(data);
    }
  }
}

function broadcastOnlineUsers() {
  broadcast({
    type: "online_users",
    users: Array.from(onlineUsers.keys())
  });
}

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    clients: wss.clients.size,
    onlineUsers: Array.from(onlineUsers.keys()),
    totalMessages: messages.length
  });
});

app.get("/messages", (req, res) => {
  res.json({ messages });
});

wss.on("connection", (ws) => {
  let currentUsername = null;

  // إرسال سجل الرسائل فور الاتصال
  ws.send(JSON.stringify({ type: "history", messages }));
  ws.send(JSON.stringify({ type: "online_users", users: Array.from(onlineUsers.keys()) }));

  ws.on("message", (raw) => {
    try {
      const data = JSON.parse(raw.toString());

      // 1. تسجيل دخول المستخدم
      if (data.type === "register" && data.username) {
        currentUsername = String(data.username).trim().slice(0, 60);
        onlineUsers.set(currentUsername, ws);
        broadcastOnlineUsers();
        return;
      }

      // 2. رسائل الدردشة العامة
      if (data.type === "chat" && data.sender && data.text) {
        const msg = {
          id: Date.now().toString() + "-" + Math.random().toString(36).slice(2, 7),
          sender: String(data.sender).trim().slice(0, 60),
          text: String(data.text).trim().slice(0, 2000),
          time: new Date().toISOString()
        };
        messages.push(msg);
        saveMessages(messages);
        broadcast({ type: "chat", message: msg });
        return;
      }

      // 3. إشارات مكالمات WebRTC (صوت وفيديو)
      const rtcTypes = ["call-offer", "call-answer", "ice-candidate", "call-hangup", "call-reject"];
      if (rtcTypes.includes(data.type) && data.target) {
        const targetWs = onlineUsers.get(data.target);
        if (targetWs && targetWs.readyState === 1) {
          targetWs.send(JSON.stringify({
            ...data,
            from: currentUsername || data.from
          }));
        } else if (data.type === "call-offer") {
          ws.send(JSON.stringify({
            type: "call-error",
            message: "المستخدم غير متصل حالياً."
          }));
        }
        return;
      }
    } catch (_) {
      ws.send(JSON.stringify({ type: "error", message: "Invalid message format" }));
    }
  });

  ws.on("close", () => {
    if (currentUsername && onlineUsers.get(currentUsername) === ws) {
      onlineUsers.delete(currentUsername);
      broadcastOnlineUsers();
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`WhatsApp Clone Server running on http://0.0.0.0:${PORT}`);
});