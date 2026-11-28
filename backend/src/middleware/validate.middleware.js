const AppError = require('../utils/appError');

const validate = (schema) => (req, res, next) => {
  try {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    if (parsed.body) req.body = parsed.body;
    if (parsed.query) req.query = parsed.query;
    if (parsed.params) req.params = parsed.params;
    next();
  } catch (err) {
    const issues = err.issues || err.errors;
    if (err.name === 'ZodError' || issues) {
      const details = (issues || []).map((e) => ({
        field: e.path.join('.').replace(/^body\./, ''),
        message: e.message,
      }));
      const error = new AppError('Validation failed', 400);
      error.details = details;
      return next(error);
    }
    next(err);
  }
};

module.exports = validate;
