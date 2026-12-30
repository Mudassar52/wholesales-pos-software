import {requests} from './context';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const DATABASE_ERRORS: Record<string, [number, string]> = {
  P2002: [409, 'A record with this email or name already exists.'],
  P2025: [404, 'Record not found.'],
  P2003: [400, 'Related record not found.'],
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
  requests.run(req,next);
}

/** One error shape for the whole API; internal details are logged, never sent to the client. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: string }>();
    let status = 500;
    let message = 'Server error. Please retry.';

    const reason=['Customer credit limit exceeded','Insufficient main warehouse stock','Invoice assigned to supply staff','Posted goods receipt is locked','Settled return is locked'].find(x=>String(error).includes(x));
    if(reason){status=409;message=reason;}
    else if(String(error).includes('Bill has customer allocations')){status=409;message='This bill has customer allocations';}
    else if(String(error).includes('Closed financial period')){status=409;message='Closed financial period';}
    else if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      const detail = typeof body === 'string' ? body : (body as { message?: string | string[] }).message;
      message = Array.isArray(detail) ? detail.join(', ') : detail ?? error.message;
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && DATABASE_ERRORS[error.code]) {
      [status, message] = DATABASE_ERRORS[error.code];
    } else if ((error as { status?: number })?.status && (error as { status: number }).status < 500) {
      status = (error as { status: number }).status; // body parser errors (too large, bad JSON)
      message = 'Invalid request.';
    }
    if (status >= 500) this.log.error(`${req.id} ${req.method} ${req.path}`, (error as Error)?.stack);
    http.getResponse<Response>().status(status).json({ statusCode: status, message, requestId: req.id });
  }
}
