import { Tracking } from './tracking';
import { cookieToken, origins } from '../auth/browser';
import { Global, Injectable, Module } from '@nestjs/common';
import {
  ConnectedSocket,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { AuthService, AuthUser } from '../auth/auth.service';
import { CacheService } from './cache.service';
import { PrismaService } from './prisma.service';

export type DataTag =
  | 'Product'
  | 'Order'
  | 'Shop'
  | 'Udhar'
  | 'Salesman'
  | 'BusinessSettings'
  | 'Admin'
  | 'Payment'
  | 'Booking'
  | 'Sync'
  | 'User';

@Injectable()
@WebSocketGateway({ cors: { origin: origins, credentials: true } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server: Server;

  constructor(
    private tracking: Tracking,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  afterInit(server: Server) {
    // Redis fan-out, so an event raised on one API instance reaches screens connected to another.
    // Commands wait for Redis to return instead of rejecting, so an outage cannot crash the process.
    const publisher = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: null,
    });
    const subscriber = publisher.duplicate();
    publisher.on('error', () => undefined);
    subscriber.on('error', () => undefined);
    server.adapter(createAdapter(publisher, subscriber));
    // The room comes from the verified token, never from a client-sent shopId.
    server.use(async (socket, next) => {
      try {
        const h = socket.handshake.headers;
        if (h.origin && !origins.includes(h.origin)) return next(new Error('Origin rejected'));
        const token = cookieToken(h.cookie) || socket.handshake.auth?.token;
        const { user, jti } = await this.auth.authenticate(token);
        socket.data.token = token;
        socket.join('login:' + jti);
        if (user.locked) return next(new Error('Account locked'));
        socket.data.user = user;
        next();
      } catch {
        next(new Error('Unauthorized'));
      }
    });
  }

  handleConnection(socket: Socket) {
    const user: AuthUser = socket.data.user;
    let busy = false;
    socket.on('gps', async (body, ack) => {
      if (typeof ack !== 'function') return;
      if (busy) return ack({ error: 'Busy' });
      busy = true;
      try {
        const { user: u, jti } = await this.auth.authenticate(socket.data.token);
        ack(await this.tracking.request(socket, this.server, u, jti, body));
      } catch (e: any) {
        ack({
          error:
            e?.constructor === Error && !(e as any).code && !/redis|connection|command/i.test(e.message)
              ? e.message
              : 'GPS service unavailable',
        });
      } finally {
        busy = false;
      }
    });
    const check = setInterval(async () => {
      try {
        const { user: u } = await this.auth.authenticate(socket.data.token);
        if (u.locked || u.lockedPages.includes('tracking')) socket.leave('fleet:' + user.tenantId);
        if (u.locked) socket.disconnect(true);
      } catch {
        socket.disconnect(true);
      }
    }, 15000);
    socket.once('disconnect', () => clearInterval(check));
    socket.join(user.role === 'super-admin' ? 'super' : `tenant:${user.tenantId}`);
  }

  @SubscribeMessage('join-shop')
  async joinShop(@ConnectedSocket() socket: Socket) {
    const { tenantId } = socket.data.user as AuthUser;
    if (tenantId) socket.emit('stock-status', { lowStockItems: await this.lowStock(tenantId) });
  }

  async lowStock(tenantId: string) {
    const products = await this.prisma.product.findMany({
      where: { tenantId },
      select: { id: true, name: true, stock: true, threshold: true },
    });
    return products.filter((p) => p.stock <= p.threshold);
  }

  /** Call after every write: drops cached reports and tells open screens to refetch. */
  async changed(tenantId: string, ...tags: DataTag[]) {
    await this.cache.invalidate(tenantId);
    this.server?.to(`tenant:${tenantId}`).emit('data-changed', { tags });
  }

  platformChanged(...tags: DataTag[]) {
    this.server?.to('super').emit('data-changed', { tags });
  }

  async stockChanged(tenantId: string, productIds: string[]) {
    if (!productIds.length) return;
    const low = await this.prisma.product.findMany({
      where: { tenantId, id: { in: productIds } },
      select: { id: true, name: true, stock: true, threshold: true },
    });
    low
      .filter((p) => p.stock <= p.threshold)
      .forEach((product) => this.server?.to(`tenant:${tenantId}`).emit('low-stock-alert', { product }));
  }

  disconnectTenant(tenantId: string) {
    this.server?.in(`tenant:${tenantId}`).disconnectSockets(true);
  }
}

@Global()
@Module({ providers: [RealtimeGateway, Tracking], exports: [RealtimeGateway, Tracking] })
export class RealtimeModule {}
