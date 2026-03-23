const router   = require('express').Router();
const db       = require('../db');
const validate = require('../middleware/validate');

// GET /itens  (filtros: categoria_id, status, nome, critico)
router.get('/', async (req, res) => {
  try {
    const { categoria_id, status, nome, critico } = req.query;
    const params = [];
    const where  = ["i.status <> 'excluido'"];

    if (categoria_id) { params.push(categoria_id); where.push(`i.categoria_id = $${params.length}`); }
    if (status)       { params.push(status);       where.push(`i.status = $${params.length}`); }
    if (nome)         { params.push(`%${nome}%`);  where.push(`i.nome ILIKE $${params.length}`); }
    if (critico === 'true') where.push('i.quantidade_atual <= i.quantidade_minima');

    const sql = `
      SELECT i.*, c.nome AS categoria_nome
        FROM itens i
        JOIN categorias c ON c.id = i.categoria_id
       WHERE ${where.join(' AND ')}
       ORDER BY i.nome`;

    const { rows } = await db.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /itens/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT i.*, c.nome AS categoria_nome
         FROM itens i JOIN categorias c ON c.id = i.categoria_id
        WHERE i.id = $1 AND i.status <> 'excluido'`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Item não encontrado' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /itens
router.post('/', validate(['nome', 'categoria_id', 'unidade_medida']), async (req, res) => {
  const { nome, descricao, categoria_id, unidade_medida, quantidade_atual = 0, quantidade_minima = 5, localizacao } = req.body;
  try {
    const { rows } = await db.query(
      `INSERT INTO itens (nome, descricao, categoria_id, unidade_medida, quantidade_atual, quantidade_minima, localizacao)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [nome.trim(), descricao || null, categoria_id, unidade_medida, quantidade_atual, quantidade_minima, localizacao || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /itens/:id
router.put('/:id', async (req, res) => {
  const { nome, descricao, categoria_id, unidade_medida, quantidade_minima, localizacao, status } = req.body;
  try {
    const { rows } = await db.query(
      `UPDATE itens SET
         nome             = COALESCE($1, nome),
         descricao        = COALESCE($2, descricao),
         categoria_id     = COALESCE($3, categoria_id),
         unidade_medida   = COALESCE($4, unidade_medida),
         quantidade_minima= COALESCE($5, quantidade_minima),
         localizacao      = COALESCE($6, localizacao),
         status           = COALESCE($7, status)
       WHERE id = $8 AND status <> 'excluido' RETURNING *`,
      [nome||null, descricao||null, categoria_id||null, unidade_medida||null,
       quantidade_minima||null, localizacao||null, status||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Item não encontrado' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /itens/:id  →  soft delete
router.delete('/:id', async (req, res) => {
  try {
    const { rows } = await db.query(
      "UPDATE itens SET status = 'excluido' WHERE id = $1 AND status <> 'excluido' RETURNING id",
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Item não encontrado' });
    res.json({ message: 'Item excluído (soft delete)', id: rows[0].id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
