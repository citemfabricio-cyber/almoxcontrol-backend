const router   = require('express').Router();
const db       = require('../db');
const validate = require('../middleware/validate');

const LIMITE_PCT = 0.20; // 20% do estoque atual

// GET /requisicoes  (filtros: status, departamento_id)
router.get('/', async (req, res) => {
  try {
    const { status, departamento_id } = req.query;
    const params = [];
    const where  = ['1=1'];

    if (status)          { params.push(status);          where.push(`r.status = $${params.length}`); }
    if (departamento_id) { params.push(departamento_id); where.push(`r.departamento_id = $${params.length}`); }

    const { rows } = await db.query(
      `SELECT r.*,
              d.nome AS departamento_nome,
              JSON_AGG(
                JSON_BUILD_OBJECT(
                  'id',                    ir.id,
                  'item_id',               ir.item_id,
                  'item_nome',             i.nome,
                  'unidade_medida',        i.unidade_medida,
                  'quantidade_solicitada', ir.quantidade_solicitada,
                  'quantidade_aprovada',   ir.quantidade_aprovada,
                  'quantidade_atendida',   ir.quantidade_atendida
                ) ORDER BY ir.id
              ) AS itens
         FROM requisicoes r
         JOIN departamentos d ON d.id = r.departamento_id
         JOIN itens_requisicao ir ON ir.requisicao_id = r.id
         JOIN itens i ON i.id = ir.item_id
        WHERE ${where.join(' AND ')}
     GROUP BY r.id, d.nome
     ORDER BY r.data_solicitacao DESC`,
      params
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /requisicoes/catalogo/:departamento_id
// Retorna itens disponíveis com limite calculado
router.get('/catalogo/:departamento_id', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT i.id, i.nome, i.descricao, i.unidade_medida,
              i.quantidade_atual, i.quantidade_minima, i.localizacao,
              c.id AS categoria_id, c.nome AS categoria_nome,
              GREATEST(1, FLOOR(i.quantidade_atual * $1))::int AS limite_pedido
         FROM itens i
         JOIN categorias c ON c.id = i.categoria_id
        WHERE i.status = 'ativo'
          AND i.quantidade_atual > 0
          AND c.ativo = TRUE
        ORDER BY c.nome, i.nome`,
      [LIMITE_PCT]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /requisicoes/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT r.*, d.nome AS departamento_nome,
              JSON_AGG(
                JSON_BUILD_OBJECT(
                  'id', ir.id, 'item_id', ir.item_id, 'item_nome', i.nome,
                  'unidade_medida', i.unidade_medida,
                  'quantidade_solicitada', ir.quantidade_solicitada,
                  'quantidade_aprovada', ir.quantidade_aprovada,
                  'quantidade_atendida', ir.quantidade_atendida
                )
              ) AS itens
         FROM requisicoes r
         JOIN departamentos d ON d.id = r.departamento_id
         JOIN itens_requisicao ir ON ir.requisicao_id = r.id
         JOIN itens i ON i.id = ir.item_id
        WHERE r.id = $1
     GROUP BY r.id, d.nome`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Requisição não encontrada' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /requisicoes  — cria nova requisição
router.post('/', validate(['departamento_id', 'itens']), async (req, res) => {
  const { departamento_id, observacao, itens } = req.body;
  if (!Array.isArray(itens) || itens.length === 0)
    return res.status(400).json({ error: 'A requisição deve ter ao menos 1 item' });

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Valida departamento
    const { rows: deptoRows } = await client.query(
      'SELECT id FROM departamentos WHERE id = $1 AND ativo = TRUE',
      [departamento_id]
    );
    if (!deptoRows.length) throw new Error('Departamento inativo ou inexistente');

    // Valida cada item e limite
    for (const it of itens) {
      const { rows: itemRows } = await client.query(
        "SELECT quantidade_atual FROM itens WHERE id = $1 AND status = 'ativo'",
        [it.item_id]
      );
      if (!itemRows.length) throw new Error(`Item ${it.item_id} inativo ou inexistente`);

      const qtdAtual  = itemRows[0].quantidade_atual;
      const limite    = Math.max(1, Math.floor(qtdAtual * LIMITE_PCT));

      if (it.quantidade_solicitada > limite)
        throw new Error(`Item ${it.item_id}: limite é ${limite} unidade(s)`);
      if (it.quantidade_solicitada > qtdAtual)
        throw new Error(`Item ${it.item_id}: estoque insuficiente`);
    }

    // Cria requisição
    const { rows: reqRows } = await client.query(
      'INSERT INTO requisicoes (departamento_id, observacao) VALUES ($1,$2) RETURNING *',
      [departamento_id, observacao || null]
    );
    const reqId = reqRows[0].id;

    // Insere itens
    for (const it of itens) {
      await client.query(
        `INSERT INTO itens_requisicao (requisicao_id, item_id, quantidade_solicitada, quantidade_aprovada)
         VALUES ($1,$2,$3,$3)`,
        [reqId, it.item_id, it.quantidade_solicitada]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ ...reqRows[0], itens });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PATCH /requisicoes/:id/aprovar  (ou recusar)
router.patch('/:id/aprovar', validate(['decisao', 'responsavel']), async (req, res) => {
  const { decisao, responsavel, ajustes = [] } = req.body; // ajustes: [{item_req_id, quantidade_aprovada}]
  if (!['aprovado', 'recusado'].includes(decisao))
    return res.status(400).json({ error: 'decisao deve ser "aprovado" ou "recusado"' });

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      "SELECT * FROM requisicoes WHERE id = $1 AND status = 'pendente' FOR UPDATE",
      [req.params.id]
    );
    if (!rows.length) throw new Error('Requisição não encontrada ou não está pendente');

    // Aplica ajustes de quantidade
    for (const aj of ajustes) {
      await client.query(
        'UPDATE itens_requisicao SET quantidade_aprovada = $1 WHERE id = $2 AND requisicao_id = $3',
        [aj.quantidade_aprovada, aj.item_req_id, req.params.id]
      );
    }

    const { rows: updated } = await client.query(
      `UPDATE requisicoes
          SET status = $1, responsavel_aprovacao = $2, data_aprovacao = NOW()
        WHERE id = $3 RETURNING *`,
      [decisao, responsavel, req.params.id]
    );

    await client.query('COMMIT');
    res.json(updated[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PATCH /requisicoes/:id/atender  — baixa o estoque
router.patch('/:id/atender', async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      "SELECT * FROM requisicoes WHERE id = $1 AND status = 'aprovado' FOR UPDATE",
      [req.params.id]
    );
    if (!rows.length) throw new Error('Requisição não encontrada ou não está aprovada');

    const { rows: itenReq } = await client.query(
      'SELECT * FROM itens_requisicao WHERE requisicao_id = $1',
      [req.params.id]
    );

    for (const ir of itenReq) {
      const qtd = ir.quantidade_aprovada;

      // Verifica estoque
      const { rows: itemRows } = await client.query(
        'SELECT nome, quantidade_atual, unidade_medida FROM itens WHERE id = $1 FOR UPDATE',
        [ir.item_id]
      );
      const item = itemRows[0];
      if (item.quantidade_atual < qtd)
        throw new Error(`Estoque insuficiente para "${item.nome}". Disponível: ${item.quantidade_atual} ${item.unidade_medida}`);

      // Baixa estoque
      await client.query(
        'UPDATE itens SET quantidade_atual = quantidade_atual - $1 WHERE id = $2',
        [qtd, ir.item_id]
      );

      // Registra movimentação
      await client.query(
        `INSERT INTO movimentacoes (item_id, tipo, quantidade, responsavel, observacao, requisicao_id)
         VALUES ($1,'saida',$2,'Sistema','Atendimento Req. #' || $3, $3)`,
        [ir.item_id, qtd, req.params.id]
      );

      // Marca como atendido
      await client.query(
        'UPDATE itens_requisicao SET quantidade_atendida = $1 WHERE id = $2',
        [qtd, ir.id]
      );
    }

    const { rows: updated } = await client.query(
      "UPDATE requisicoes SET status = 'atendido' WHERE id = $1 RETURNING *",
      [req.params.id]
    );

    await client.query('COMMIT');
    res.json(updated[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = router;
