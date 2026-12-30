export class RetryableError extends Error {
  constructor(message, statusCode, originalError = null) {
    super(message);
    this.name = 'RetryableError';
    this.statusCode = statusCode;
    this.originalError = originalError;
  }
}

export class NonRetryableError extends Error {
  constructor(message, statusCode, originalError = null) {
    super(message);
    this.name = 'NonRetryableError';
    this.statusCode = statusCode;
    this.originalError = originalError;
  }
}

export function isStatusRetryable(statusCode) {
  // Retry on rate limit (429) or transient downstream server errors (5xx)
  return statusCode === 429 || (statusCode >= 500 && statusCode <= 599);
}

export function calculateBackoff(attempt, initialDelay = 150, maxDelay = 3000, jitterPercent = 0.2) {
  const exponential = Math.min(maxDelay, initialDelay * Math.pow(2, attempt));
  // Add jitter within +/- jitterPercent
  const jitterFactor = 1 + (Math.random() * 2 - 1) * jitterPercent;
  return Math.max(20, Math.floor(exponential * jitterFactor));
}

export async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
