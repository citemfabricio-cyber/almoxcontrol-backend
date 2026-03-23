/**
 * Middleware: garante que os campos obrigatórios estejam presentes no body.
 * Uso: validate(['nome','categoria_id'])
 */
const validate = (fields) => (req, res, next) => {
  const missing = fields.filter((f) => {
    const v = req.body[f];
    return v === undefined || v === null || v === '';
  });
  if (missing.length) {
    return res.status(400).json({
      error: `Campos obrigatórios ausentes: ${missing.join(', ')}`,
    });
  }
  next();
};

module.exports = validate;
