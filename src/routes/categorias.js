const router   = require('express').Router();
const db       = require('../db');
const validate = require('../middleware/validate');

// GET /categorias
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT c.*,
              COUNT(i.id) FILTER (WHERE i.status <> 'excluido') AS total_itens
         FROM categorias c
    LEFT JOIN itens i ON i.categoria_id = c.id
        WHERE ($1::boolean IS NULL OR c.ativo = $1)
     GROUP BY c.id
     ORDER BY c.nome`,
      [req.query.ativo !== undefined ? req.query.ativo === 'true' : null]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /categorias/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM categorias WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Categoria não encontrada' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /categorias
router.post('/', validate(['nome']), async (req, res) => {
  const { nome, descricao } = req.body;
  try {
    const { rows } = await db.query(
      'INSERT INTO categorias (nome, descricao) VALUES ($1, $2) RETURNING *',
      [nome.trim(), descricao || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /categorias/:id
router.put('/:id', async (req, res) => {
  const { nome, descricao, ativo } = req.body;
  try {
    const { rows } = await db.query(
      `UPDATE categorias SET
         nome      = COALESCE($1, nome),
         descricao = COALESCE($2, descricao),
         ativo     = COALESCE($3, ativo)
       WHERE id = $4 RETURNING *`,
      [nome || null, descricao || null, ativo !== undefined ? ativo : null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Categoria não encontrada' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
