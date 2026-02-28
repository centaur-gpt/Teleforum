import express from "express";
import { createServer as createViteServer } from "vite";
import { WebSocketServer, WebSocket } from "ws";
import http from "http";
import Database from "better-sqlite3";
import path from "path";

const dbPath = process.env.NODE_ENV === 'production' ? '/data/forum.db' : 'forum.db';
const db = new Database(dbPath);

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL DEFAULT 'general',
    user TEXT NOT NULL,
    content TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });

  app.use(express.json());

  // API Routes
  app.get("/api/messages/:channel", (req, res) => {
    const { channel } = req.params;
    const messages = db.prepare("SELECT * FROM messages WHERE channel = ? ORDER BY timestamp ASC").all(channel);
    res.json(messages);
  });

  // WebSocket handling
  wss.on("connection", (ws) => {
    console.log("New client connected");

    ws.on("message", (data) => {
      try {
        const parsedData = JSON.parse(data.toString());
        console.log("Received message:", parsedData);
        const { user, content, channel = 'general' } = parsedData;
        
        const stmt = db.prepare("INSERT INTO messages (user, content, channel) VALUES (?, ?, ?)");
        const info = stmt.run(user, content, channel);
        
        const newMessage = {
          id: info.lastInsertRowid,
          user,
          content,
          channel,
          timestamp: new Date().toISOString()
        };

        // Broadcast to all clients
        const broadcastData = JSON.stringify({ type: "new_message", payload: newMessage });
        wss.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(broadcastData);
          }
        });
      } catch (err) {
        console.error("Error processing message:", err);
      }
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(process.cwd(), "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(process.cwd(), "dist", "index.html"));
    });
  }

  const PORT = 3000;
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
