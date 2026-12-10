const express = require("express");
const cors = require("cors");
const { v4: uuidv4 } = require("uuid");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// ============ STORAGE (en memoria) ============
let rooms = [];          // salas activas
let levels = [];         // niveles globales publicados
const ROOM_TIMEOUT = 1000 * 60 * 30; // 30 minutos sin actividad = se borra

// Limpiar salas viejas cada 2 minutos
setInterval(() => {
  const now = Date.now();
  rooms = rooms.filter(r => (now - r.lastActivity) < ROOM_TIMEOUT);
}, 120000);

// ============ HELPERS ============
function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function cleanRoom(room) {
  return {
    id: room.id,
    name: room.name,
    code: room.code,
    mode: room.mode || "Online",
    private: !!room.private,
    players: room.players || 1,
    maxPlayers: room.maxPlayers || 5,
    host: room.host || "Player",
    createdAt: room.createdAt
  };
}

// ============ ROUTES ============

// Health check (útil para Render)
app.get("/", (req, res) => {
  res.json({
    status: "online",
    message: "Syobon Action Extra+ Server",
    rooms: rooms.length,
    levels: levels.length
  });
});

// GET /api/rooms?mode=Online
app.get("/api/rooms", (req, res) => {
  const mode = (req.query.mode || "Online").toString();
  const list = rooms
    .filter(r => !r.private && (r.mode === mode || mode === "All"))
    .map(cleanRoom);

  res.json({ rooms: list });
});

// GET /api/rooms/code/:code
app.get("/api/rooms/code/:code", (req, res) => {
  const code = (req.params.code || "").toUpperCase().trim();
  const room = rooms.find(r => r.code === code);

  if (room) {
    room.lastActivity = Date.now();
    res.json({ room: cleanRoom(room) });
  } else {
    res.status(404).json({ error: "Room not found" });
  }
});

// POST /api/rooms  (crear sala)
app.post("/api/rooms", (req, res) => {
  try {
    const body = req.body || {};
    const name = (body.name || "Room").toString().slice(0, 24);
    const isPrivate = !!body.private;
    const mode = (body.mode || "Online").toString();
    const maxPlayers = Math.min(Math.max(parseInt(body.maxPlayers) || 5, 2), 8);
    const host = (body.host || body.playerName || "Player").toString().slice(0, 16);

    const room = {
      id: uuidv4(),
      name,
      code: makeCode(),
      private: isPrivate,
      mode,
      maxPlayers,
      players: 1,
      host,
      createdAt: Date.now(),
      lastActivity: Date.now()
    };

    rooms.push(room);

    res.json({
      success: true,
      room: cleanRoom(room)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not create room" });
  }
});

// GET /api/levels
app.get("/api/levels", (req, res) => {
  res.json({ levels });
});

// POST /api/levels  (publicar nivel)
app.post("/api/levels", (req, res) => {
  try {
    const body = req.body || {};
    const name = (body.name || "Untitled").toString().slice(0, 32);
    const author = (body.author || body.playerName || "Player").toString().slice(0, 16);
    const data = body.data || body.levelData || null;

    if (!data) {
      return res.status(400).json({ error: "Missing level data" });
    }

    const level = {
      id: uuidv4(),
      name,
      author,
      data,
      createdAt: Date.now()
    };

    levels.unshift(level); // más nuevos primero
    if (levels.length > 100) levels = levels.slice(0, 100); // límite simple

    res.json({
      success: true,
      level: {
        id: level.id,
        name: level.name,
        author: level.author
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not publish level" });
  }
});

// Extra: borrar sala (opcional)
app.delete("/api/rooms/:id", (req, res) => {
  const id = req.params.id;
  const before = rooms.length;
  rooms = rooms.filter(r => r.id !== id);
  res.json({ deleted: before !== rooms.length });
});

// ============ START ============
app.listen(PORT, () => {
  console.log(`Syobon Action Server running on port ${PORT}`);
});
