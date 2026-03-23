const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host:     process.env.DB_HOST     || 'localhost',
  port:     process.env.DB_PORT     || 5432,
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME     || 'almoxcontrol',
});

pool.on('connect', () => console.log('✅ PostgreSQL conectado'));
pool.on('error',   (err) => console.error('❌ Erro no pool:', err));

module.exports = pool;
