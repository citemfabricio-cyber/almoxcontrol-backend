const router   = require('express').Router();
const db       = require('../db');
const validate = require('../middleware/validate');

// GET /movimentacoes  (filtros: item_id, tipo, responsavel)
router.get('/', async (req, res) => {
  try {
    const { item_id, tipo, responsavel } = req.query;
    const params = [];
    const where  = ['1=1'];

    if (item_id)     { params.push(item_id);          where.push(`m.item_id = $${params.length}`); }
    if (tipo)        { params.push(tipo);              where.push(`m.tipo = $${params.length}`); }
    if (responsavel) { params.push(`%${responsavel}%`); where.push(`m.responsavel ILIKE $${params.length}`); }

    const { rows } = await db.query(
      `SELECT m.*, i.nome AS item_nome, i.unidade_medida
         FROM movimentacoes m
         JOIN itens i ON i.id = m.item_id
        WHERE ${where.join(' AND ')}
        ORDER BY m.data_movimentacao DESC`,
      params
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /movimentacoes
router.post('/', validate(['item_id', 'tipo', 'quantidade', 'responsavel']), async (req, res) => {
  const { item_id, tipo, quantidade, responsavel, observacao, requisicao_id } = req.body;
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    // Busca item com lock
    const { rows: itemRows } = await client.query(
      "SELECT * FROM itens WHERE id = $1 AND status = 'ativo' FOR UPDATE",
      [item_id]
    );
    if (!itemRows.length) throw new Error('Item não encontrado ou inativo');

    const item = itemRows[0];
    let novaQtd = item.quantidade_atual;

    if (tipo === 'entrada')       novaQtd += parseInt(quantidade);
    else if (tipo === 'saida')    novaQtd -= parseInt(quantidade);
    else if (tipo === 'ajuste')   novaQtd  = parseInt(quantidade);

    if (novaQtd < 0) throw new Error(`Estoque insuficiente. Disponível: ${item.quantidade_atual} ${item.unidade_medida}`);

    // Atualiza estoque
    await client.query('UPDATE itens SET quantidade_atual = $1 WHERE id = $2', [novaQtd, item_id]);

    // Registra movimentação
    const { rows: movRows } = await client.query(
      `INSERT INTO movimentacoes (item_id, tipo, quantidade, responsavel, observacao, requisicao_id)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [item_id, tipo, quantidade, responsavel, observacao || null, requisicao_id || null]
    );

    await client.query('COMMIT');
    res.status(201).json({ movimentacao: movRows[0], quantidade_atual: novaQtd });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = router;
