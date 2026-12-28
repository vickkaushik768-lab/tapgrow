export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'bad_request', message, details);
export const unauthorized = (message = 'Sign in to continue.') =>
  new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'You do not have access to this business.') =>
  new AppError(403, 'forbidden', message);
export const notFound = (message = 'Not found.') => new AppError(404, 'not_found', message);
export const conflict = (message: string, details?: unknown) =>
  new AppError(409, 'conflict', message, details);
export const tooMany = (message = 'Too many requests. Please wait a moment.') =>
  new AppError(429, 'rate_limited', message);
export const notConfigured = (message: string, details?: unknown) =>
  new AppError(503, 'not_configured', message, details);
export const unavailable = (message: string, details?: unknown) =>
  new AppError(503, 'unavailable', message, details);
