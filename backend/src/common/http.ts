import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const DATABASE_ERRORS: Record<string, [number, string]> = {
  P2002: [409, 'Yeh record (email ya naam) pehle se maujood hai.'],
  P2025: [404, 'Record nahi mila.'],
  P2003: [400, 'Related record nahi mila.'],
};

/** Gives every request an id and logs failures and slow calls against it. */
export function requestContext(req: Request & { id?: string }, res: Response, next: NextFunction) {
  const started = Date.now();
  req.id = randomUUID();
  res.setHeader('X-Request-Id', req.id);
  res.on('finish', () => {
    const ms = Date.now() - started;
    if (res.statusCode >= 500 || ms > 2000) {
      new Logger('HTTP').warn(`${req.id} ${req.method} ${req.path} ${res.statusCode} ${ms}ms`);
    }
  });
  next();
}

/** One error shape for the whole API; internal details are logged, never sent to the client. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: string }>();
    let status = 500;
    let message = 'Server mein masla aaya. Dobara try karein.';

    if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      const detail = typeof body === 'string' ? body : (body as { message?: string | string[] }).message;
      message = Array.isArray(detail) ? detail.join(', ') : detail ?? error.message;
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && DATABASE_ERRORS[error.code]) {
      [status, message] = DATABASE_ERRORS[error.code];
    } else if ((error as { status?: number })?.status && (error as { status: number }).status < 500) {
      status = (error as { status: number }).status; // body parser errors (too large, bad JSON)
      message = 'Request theek nahi hai.';
    }
    if (status >= 500) this.log.error(`${req.id} ${req.method} ${req.path}`, (error as Error)?.stack);
    http.getResponse<Response>().status(status).json({ statusCode: status, message, requestId: req.id });
  }
}
