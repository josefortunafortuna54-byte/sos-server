const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");

const app = express();
const PORT = 3000;

app.use(cors());
app.use(bodyParser.json());

let alerts = [];

// rota teste
app.get("/", (req, res) => {
  res.send("🚓 SOS Esquadra API ativa");
});

// listar alertas
app.get("/alerts", (req, res) => {
  res.json(alerts);
});

// receber alerta
app.post("/alerts", (req, res) => {
  const newAlert = {
    id: Date.now(),
    name: req.body.name,
    location: req.body.location,
    status: "pendente",
  };

  alerts.push(newAlert);
  console.log("🚨 Novo alerta:", newAlert);

  res.json({ message: "Alerta recebido com sucesso!" });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚓 Servidor SOS rodando em http://0.0.0.0:${PORT}`);
});
