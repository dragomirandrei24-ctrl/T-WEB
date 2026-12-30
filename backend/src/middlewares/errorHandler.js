import { StateMachineError } from '../state-machine/transitions.js';

export function errorHandler(err, req, res, next) {
  // If response is already sent, delegate to Express default handler
  if (res.headersSent) {
    return next(err);
  }

  // State Machine Invariant errors
  if (err instanceof StateMachineError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      details: {
        fromState: err.fromState,
        toState: err.toState,
        role: err.role,
        productId: err.productId
      }
    });
  }

  // Sequelize Validation Errors
  if (err.name === 'SequelizeValidationError') {
    return res.status(400).json({
      error: 'Database validation failed',
      code: 'SEQUELIZE_VALIDATION_ERROR',
      details: err.errors.map((e) => ({
        field: e.path,
        message: e.message
      }))
    });
  }

  // Sequelize Unique Constraint Errors
  if (err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({
      error: 'Resource already exists with conflicting unique field',
      code: 'DUPLICATE_RESOURCE',
      details: err.errors.map((e) => ({
        field: e.path,
        value: e.value
      }))
    });
  }

  // Sequelize Foreign Key Constraint Errors
  if (err.name === 'SequelizeForeignKeyConstraintError') {
    return res.status(400).json({
      error: 'Referenced related record does not exist or cannot be removed.',
      code: 'FOREIGN_KEY_ERROR'
    });
  }

  // Malformed JSON payload from express.json()
  if (err instanceof SyntaxError && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'Malformed JSON request body.',
      code: 'INVALID_JSON'
    });
  }

  // General Application or HTTP Errors
  const status = err.status || err.statusCode || 500;
  const isProdInternalError = status >= 500 && process.env.NODE_ENV === 'production';
  const message = isProdInternalError ? 'Internal Server Error' : (err.message || 'Internal Server Error');

  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error('[SERVER ERROR]', err);
  }

  return res.status(status).json({
    error: message,
    code: err.code || 'INTERNAL_ERROR'
  });
}
