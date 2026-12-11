const express = require("express");
const cors = require("cors");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const app = express();
const PORT = Number(process.env.PORT || 5173);
const HOST = "0.0.0.0";
const DATA_DIR = path.join(__dirname, "data");
const LEVELS_FILE = path.join(DATA_DIR, "levels.json");
const rooms = new Map();

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(LEVELS_FILE)) {
    fs.writeFileSync(LEVELS_FILE, "[]", "utf8");
}

app.use(cors());
app.use(express.json({ limit: "10mb" }));

function readLevels() {
    try {
        const value = JSON.parse(fs.readFileSync(LEVELS_FILE, "utf8"));
        return Array.isArray(value) ? value : [];
    } catch (error) {
        console.error("No se pudo leer data/levels.json:", error.message);
        return [];
    }
}

function writeLevels(levels) {
    fs.writeFileSync(LEVELS_FILE, JSON.stringify(levels, null, 2), "utf8");
}

app.get("/", (_req, res) => {
    res.type("text").send("SyobonAction server is running.");
});

app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "SyobonAction server" });
});

const PLAYER_TIMEOUT_MS = 15000;
const MAX_PLAYERS_CAP = 8;

function cleanName(value, fallback) {
    const text = String(value == null ? "" : value).trim().slice(0, 30);
    return text || fallback;
}

function pruneRooms() {
    const now = Date.now();

    for (const [code, room] of rooms) {
        room.players = room.players.filter(
            (p) => now - p.lastSeen < PLAYER_TIMEOUT_MS
        );

        if (room.players.length === 0) {
            rooms.delete(code);
            continue;
        }

        if (!room.players.some((p) => p.id === room.hostId)) {
            room.hostId = room.players[0].id;
        }
    }
}

setInterval(pruneRooms, 5000).unref();

function publicRoom(room) {
    return {
        code: room.code,
        name: room.name,
        mode: room.mode,
        private: room.private,
        players: room.players.length,
        maxPlayers: room.maxPlayers,
        status: room.status,
        hostId: room.hostId,
        levelId: room.levelId,
        infLives: room.infLives,
        matchId: room.matchId,
        winner: room.winner
    };
}

function snapshot(room) {
    return {
        ...publicRoom(room),
        playerList: room.players.map((p) => ({
            id: p.id,
            name: p.name,
            x: p.x,
            y: p.y,
            facing: p.facing,
            spr: p.spr,
            img: p.img,
            dead: p.dead,
            ready: p.ready
        }))
    };
}

function addPlayer(room, playerName) {
    const player = {
        id: crypto.randomUUID().slice(0, 8),
        name: cleanName(playerName, "Player"),
        x: 0,
        y: 0,
        facing: 1,
        spr: 0,
        img: 0,
        dead: false,
        ready: false,
        lastSeen: Date.now()
    };

    room.players.push(player);
    return player;
}

function findPlayer(room, playerId) {
    return room.players.find((p) => p.id === String(playerId));
}

// LISTAR SALAS

app.get("/api/rooms", (req, res) => {
    pruneRooms();

    const mode = typeof req.query.mode === "string"
        ? req.query.mode
        : "Online";

    const visibleRooms = [...rooms.values()]
        .filter((room) => !room.private && room.mode === mode)
        .map(publicRoom);

    res.json({ rooms: visibleRooms });
});

// BUSCAR SALA PRIVADA

app.get("/api/rooms/code/:code", (req, res) => {
    pruneRooms();

    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room || !room.private) {
        return res.status(404).json({ error: "Room not found" });
    }

    res.json({ room: publicRoom(room) });
});

// CREAR SALA

app.post("/api/rooms", (req, res) => {
    const {
        name,
        mode,
        private: isPrivate,
        maxPlayers,
        playerName
    } = req.body || {};

    if (
        typeof name !== "string" ||
        !name.trim() ||
        name.trim().length > 30
    ) {
        return res.status(400).json({
            error: "Invalid room name."
        });
    }

    const cap = Number(maxPlayers);

    if (!Number.isInteger(cap) || cap < 2 || cap > MAX_PLAYERS_CAP) {
        return res.status(400).json({
            error: "Invalid player limit."
        });
    }

    const code = isPrivate
        ? String(crypto.randomInt(100000, 999999))
        : crypto.randomUUID().slice(0, 8).toUpperCase();

    const room = {
        code,
        name: name.trim(),
        mode: mode === "Competitive" ? "Competitive" : "Online",
        private: Boolean(isPrivate),
        maxPlayers: cap,
        players: [],
        hostId: "",
        status: "lobby",
        levelId: "",
        infLives: false,
        matchId: 0,
        winner: "",
        createdAt: new Date().toISOString()
    };

    const host = addPlayer(room, playerName);
    room.hostId = host.id;

    rooms.set(code, room);

    res.status(201).json({
        ok: true,
        playerId: host.id,
        room: snapshot(room)
    });
});

// UNIRSE A UNA SALA

app.post("/api/rooms/:code/join", (req, res) => {
    pruneRooms();

    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    if (room.players.length >= room.maxPlayers) {
        return res.status(409).json({ error: "Room is full" });
    }

    if (
        room.kicked &&
        room.kicked.has(
            cleanName(req.body && req.body.playerName, "Player")
        )
    ) {
        return res.status(403).json({
            error: "You were kicked from this room"
        });
    }

    const player = addPlayer(room, req.body && req.body.playerName);

    res.json({
        ok: true,
        playerId: player.id,
        room: snapshot(room)
    });
});

// SALIR DE UNA SALA

app.post("/api/rooms/:code/leave", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (room) {
        room.players = room.players.filter(
            (p) => p.id !== String((req.body || {}).playerId)
        );

        if (room.players.length === 0) {
            rooms.delete(room.code);
        } else if (!room.players.some((p) => p.id === room.hostId)) {
            room.hostId = room.players[0].id;
        }
    }

    res.json({ ok: true });
});

// SINCRONIZACIÓN MULTIJUGADOR

app.post("/api/rooms/:code/sync", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    const body = req.body || {};
    const player = findPlayer(room, body.playerId);

    if (!player) {
        return res.status(403).json({ error: "kicked" });
    }

    player.lastSeen = Date.now();

    const num = (v, d) =>
        Number.isFinite(Number(v)) ? Number(v) : d;

    player.x = num(body.x, player.x);
    player.y = num(body.y, player.y);
    player.facing = num(body.facing, 1) < 0 ? -1 : 1;
    player.spr = num(body.spr, 0);
    player.img = num(body.img, 0);
    player.dead = Boolean(body.dead);

    res.json({
        ok: true,
        room: snapshot(room)
    });
});

// CONFIGURACIÓN DE SALA

app.post("/api/rooms/:code/settings", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    const body = req.body || {};

    if (String(body.playerId) !== room.hostId) {
        return res.status(403).json({
            error: "Only the host can do that"
        });
    }

    if (typeof body.levelId === "string") {
        room.levelId = body.levelId.slice(0, 64);
    }

    if (typeof body.infLives === "boolean") {
        room.infLives = body.infLives;
    }

    res.json({
        ok: true,
        room: snapshot(room)
    });
});

// INICIAR PARTIDA

app.post("/api/rooms/:code/start", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    const body = req.body || {};

    if (String(body.playerId) !== room.hostId) {
        return res.status(403).json({
            error: "Only the host can start"
        });
    }

    if (typeof body.levelId === "string") {
        room.levelId = body.levelId.slice(0, 64);
    }

    if (typeof body.infLives === "boolean") {
        room.infLives = body.infLives;
    }

    room.status = "playing";
    room.winner = "";
    room.matchId += 1;

    res.json({
        ok: true,
        room: snapshot(room)
    });
});

// FINALIZAR PARTIDA

app.post("/api/rooms/:code/finish", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    const player = findPlayer(
        room,
        (req.body || {}).playerId
    );

    if (player && room.status === "playing") {
        room.status = "lobby";
        room.winner = player.name;
    }

    res.json({
        ok: true,
        room: snapshot(room)
    });
});

// VOLVER AL LOBBY

app.post("/api/rooms/:code/lobby", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    if (String((req.body || {}).playerId) === room.hostId) {
        room.status = "lobby";
    }

    res.json({
        ok: true,
        room: snapshot(room)
    });
});

// EXPULSAR JUGADOR

app.post("/api/rooms/:code/kick", (req, res) => {
    const room = rooms.get(String(req.params.code).toUpperCase());

    if (!room) {
        return res.status(404).json({ error: "Room not found" });
    }

    const body = req.body || {};

    if (String(body.playerId) !== room.hostId) {
        return res.status(403).json({
            error: "Only the host can kick"
        });
    }

    const target = findPlayer(room, body.targetId);

    if (!target || target.id === room.hostId) {
        return res.status(400).json({
            error: "Invalid target"
        });
    }

    if (!room.kicked) {
        room.kicked = new Set();
    }

    room.kicked.add(target.name);

    room.players = room.players.filter(
        (p) => p.id !== target.id
    );

    res.json({
        ok: true,
        room: snapshot(room)
    });
});

// LISTAR NIVELES

app.get("/api/levels", (_req, res) => {
    const levels = readLevels().map(
        ({ id, name, author, createdAt }) => ({
            id,
            name,
            author,
            createdAt
        })
    );

    res.json({ levels });
});

// DESCARGAR UN NIVEL

app.get("/api/levels/:id", (req, res) => {
    const level = readLevels().find(
        (item) => item.id === req.params.id
    );

    if (!level) {
        return res.status(404).json({
            error: "Level not found"
        });
    }

    res.json(level);
});

// PUBLICAR UN NIVEL

app.post("/api/levels", (req, res) => {
    const body = req.body || {};
    const { name, author } = body;

    if (
        typeof name !== "string" ||
        !name.trim() ||
        name.trim().length > 26
    ) {
        return res.status(400).json({
            error: "Invalid level name (1-26 characters)."
        });
    }

    // Aceptar JSON como objeto o como texto.

    let parsedData = body.data;

    if (typeof parsedData === "string") {
        try {
            parsedData = JSON.parse(parsedData);
        } catch (_error) {
            return res.status(400).json({
                error: "Level data is not valid JSON."
            });
        }
    }

    if (
        !parsedData ||
        typeof parsedData !== "object" ||
        Array.isArray(parsedData)
    ) {
        return res.status(400).json({
            error: "Missing level data."
        });
    }

    // No bloquear publicaciones por falta de instancias
    // o de PointPlayer.

    const savedInstances = Array.isArray(parsedData.instances)
        ? parsedData.instances
        : (
            Array.isArray(body.instances)
                ? body.instances
                : []
        );

    function getObjectName(item) {
        if (
            !item ||
            typeof item !== "object" ||
            Array.isArray(item)
        ) {
            return "";
        }

        const candidates = [
            item.object_name,
            item.object,
            item.obj,
            item.name
        ];

        for (const candidate of candidates) {
            if (
                typeof candidate === "string" &&
                candidate.trim()
            ) {
                return candidate.trim();
            }
        }

        return "";
    }

    const hasPlayerPoint = savedInstances.some(
        (item) =>
            getObjectName(item).toLowerCase() === "pointplayer"
    );

    const objectNames = [
        ...new Set(
            savedInstances
                .map(getObjectName)
                .filter(Boolean)
        )
    ].slice(0, 12);

    if (savedInstances.length === 0) {
        console.warn(
            "[levels] publicación recibida sin instancias",
            { name: name.trim() }
        );
    } else if (!hasPlayerPoint) {
        console.warn(
            "[levels] publicación recibida sin PointPlayer",
            {
                name: name.trim(),
                instanceCount: savedInstances.length,
                objectNames
            }
        );
    } else {
        console.log(
            "[levels] instancias recibidas",
            {
                name: name.trim(),
                instanceCount: savedInstances.length,
                hasPlayerPoint,
                objectNames
            }
        );
    }

    const normalizedData = {
        ...parsedData,
        instances: savedInstances
    };

    const levels = readLevels();

    const level = {
        id: crypto.randomUUID(),
        name: name.trim(),
        author:
            typeof author === "string" && author.trim()
                ? author.trim().slice(0, 30)
                : "Player",
        createdAt: new Date().toISOString(),
        data: normalizedData
    };

    try {
        levels.unshift(level);
        writeLevels(levels);
    } catch (error) {
        console.error(
            "[levels] no se pudo guardar el nivel:",
            error.message
        );

        return res.status(500).json({
            error: "Could not save level."
        });
    }

    res.status(201).json({
        ok: true,
        id: level.id,
        name: level.name,
        instanceCount: savedInstances.length,
        hasPlayerPoint
    });
});

// INICIAR SERVIDOR

app.listen(PORT, HOST, () => {
    console.log(
        `SyobonAction server listening on http://${HOST}:${PORT}`
    );
});
