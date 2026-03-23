require('dotenv').config();
const express  = require('express');
const cors     = require('cors');

const app = express();

// ─── Middlewares ──────────────────────────────────────────────
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:5173' }));
app.use(express.json());

// ─── Request logger (dev) ─────────────────────────────────────
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// ─── Rotas ────────────────────────────────────────────────────
app.use('/api/categorias',    require('./src/routes/categorias'));
app.use('/api/itens',         require('./src/routes/itens'));
app.use('/api/movimentacoes', require('./src/routes/movimentacoes'));
app.use('/api/departamentos', require('./src/routes/departamentos'));
app.use('/api/requisicoes',   require('./src/routes/requisicoes'));

// ─── Health check ─────────────────────────────────────────────
app.get('/health', (_req, res) =>
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
);

// ─── 404 catch-all ────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// ─── Error handler ────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor' });
});

// ─── Start ────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`🚀 API rodando em http://localhost:${PORT}`));
