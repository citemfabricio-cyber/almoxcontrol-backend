const router   = require('express').Router();
const db       = require('../db');
const validate = require('../middleware/validate');

// GET /departamentos
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT * FROM departamentos WHERE ($1::boolean IS NULL OR ativo = $1) ORDER BY nome',
      [req.query.ativo !== undefined ? req.query.ativo === 'true' : null]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /departamentos/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM departamentos WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Departamento não encontrado' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /departamentos
router.post('/', validate(['nome']), async (req, res) => {
  const { nome, responsavel } = req.body;
  try {
    const { rows } = await db.query(
      'INSERT INTO departamentos (nome, responsavel) VALUES ($1, $2) RETURNING *',
      [nome.trim(), responsavel || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /departamentos/:id
router.put('/:id', async (req, res) => {
  const { nome, responsavel, ativo } = req.body;
  try {
    const { rows } = await db.query(
      `UPDATE departamentos SET
         nome        = COALESCE($1, nome),
         responsavel = COALESCE($2, responsavel),
         ativo       = COALESCE($3, ativo)
       WHERE id = $4 RETURNING *`,
      [nome||null, responsavel||null, ativo !== undefined ? ativo : null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Departamento não encontrado' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
