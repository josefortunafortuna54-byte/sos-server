const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
require("dotenv").config();

const app = express();
const server = http.createServer(app);

// ─── Socket.IO ────────────────────────────────────────────────
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST", "PUT"] },
});

io.on("connection", (socket) => {
  console.log("🔌 Cliente conectado:", socket.id);

  socket.on("join_emergency", (emergencyId) => {
    socket.join(emergencyId);
    console.log(`📡 Sala: ${emergencyId}`);
  });

  socket.on("disconnect", () => {
    console.log("❌ Desconectado:", socket.id);
  });
});

app.set("io", io);

// ─── Middlewares ───────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// ─── MongoDB ───────────────────────────────────────────────────
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("✅ MongoDB conectado"))
  .catch((err) => console.log("❌ Erro MongoDB:", err.message));

// ─── Modelos inline (fallback se src/ não carregar) ────────────
const OccurrenceSchema = new mongoose.Schema({
  userName: { type: String, required: true },
  location: { lat: Number, lng: Number },
  type: { type: String, default: "Emergência" },
  status: {
    type: String,
    enum: ["Pendente", "Despachado", "A caminho", "No local", "Finalizado"],
    default: "Pendente",
  },
  agent: { type: mongoose.Schema.Types.ObjectId, ref: "Agent", default: null },
  vehicleLocation: { latitude: Number, longitude: Number },
  eta: { type: Number, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

const GpsSchema = new mongoose.Schema({
  agente: String,
  lat: Number,
  lng: Number,
  velocidade: Number,
  precisao: Number,
  timestamp: { type: Date, default: Date.now },
});

// Evitar redefinição de modelos no hot-reload
const Occurrence =
  mongoose.models.Occurrence || mongoose.model("Occurrence", OccurrenceSchema);
const Gps = mongoose.models.Gps || mongoose.model("Gps", GpsSchema);

// ─── Rotas /api/occurrences ────────────────────────────────────

// POST — criar ocorrência (Flutter SOS)
app.post("/api/occurrences", async (req, res) => {
  try {
    const occurrence = await Occurrence.create(req.body);
    io.emit("new_occurrence", occurrence);
    res.status(201).json(occurrence);
  } catch (err) {
    res.status(500).json({ error: "Erro ao criar ocorrência", detail: err.message });
  }
});

// GET — listar todas as ocorrências
app.get("/api/occurrences", async (req, res) => {
  try {
    const list = await Occurrence.find()
      .populate("agent", "name")
      .sort({ createdAt: -1 });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: "Erro ao listar ocorrências" });
  }
});

// GET — detalhe + ETA de uma ocorrência
app.get("/api/occurrences/:id/status", async (req, res) => {
  try {
    const occurrence = await Occurrence.findById(req.params.id).populate("agent");
    if (!occurrence) return res.status(404).json({ error: "Não encontrada" });
    res.json({ status: occurrence.status, eta: occurrence.eta, occurrence });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT — actualizar status
app.put("/api/occurrences/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ["Despachado", "A caminho", "No local", "Finalizado"];
    if (!allowed.includes(status))
      return res.status(400).json({ error: "Status inválido" });

    const occurrence = await Occurrence.findByIdAndUpdate(
      req.params.id,
      { status, updatedAt: Date.now() },
      { new: true }
    );

    io.to(req.params.id).emit("status_update", { status });
    io.emit("occurrence_updated", occurrence);
    res.json(occurrence);
  } catch (err) {
    res.status(500).json({ error: "Erro ao actualizar status" });
  }
});

// PUT — aceitar ocorrência (atribuir agente)
app.put("/api/occurrences/:id/accept", async (req, res) => {
  try {
    const { agentId } = req.body;
    const occurrence = await Occurrence.findById(req.params.id);
    if (!occurrence) return res.status(404).json({ error: "Não encontrada" });
    if (occurrence.agent)
      return res.status(400).json({ error: "Já aceite por outro agente" });

    occurrence.agent = agentId;
    occurrence.status = "Despachado";
    await occurrence.save();

    const updated = await Occurrence.findById(req.params.id).populate("agent", "name");
    io.emit("occurrence_updated", updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: "Erro ao aceitar" });
  }
});

// ─── Rota /api/gps (Flutter GPS em tempo real) ────────────────
app.post("/api/gps", async (req, res) => {
  try {
    const entry = await Gps.create(req.body);
    io.emit("gps_update", entry);
    res.status(201).json(entry);
  } catch (err) {
    res.status(500).json({ error: "Erro ao guardar GPS" });
  }
});

app.get("/api/gps/latest", async (req, res) => {
  try {
    const entries = await Gps.find().sort({ timestamp: -1 }).limit(20);
    res.json(entries);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Manter rotas antigas (compatibilidade) ───────────────────
// /alerts → alias de /api/occurrences
app.get("/alerts", async (req, res) => {
  try {
    const list = await Occurrence.find().sort({ createdAt: -1 });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Health check ──────────────────────────────────────────────
app.get("/", (req, res) => {
  res.json({
    status: "🚓 SOS Esquadra API",
    routes: [
      "GET  /api/occurrences",
      "POST /api/occurrences",
      "PUT  /api/occurrences/:id/status",
      "PUT  /api/occurrences/:id/accept",
      "GET  /api/occurrences/:id/status",
      "POST /api/gps",
      "GET  /api/gps/latest",
    ],
  });
});

// ─── Importar rotas src/ se existirem ─────────────────────────
try {
  const authRoutes = require("./src/routes/auth.routes");
  const agentRoutes = require("./src/routes/agent.routes");
  app.use("/api/auth", authRoutes);
  app.use("/api/agents", agentRoutes);
  console.log("✅ Rotas auth e agents carregadas");
} catch (e) {
  console.log("⚠️  Rotas auth/agents não encontradas:", e.message);
}

// ─── Iniciar servidor ──────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🔥 Servidor na porta ${PORT}`);
});
