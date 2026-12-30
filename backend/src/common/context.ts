import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma } from '@prisma/client';
export const requests = new AsyncLocalStorage<{ user?: { id: string }; method: string }>();
export async function reference(tx: Prisma.TransactionClient, reason: string, ref: string) {
  await tx.$executeRaw`SELECT set_config('pos.reason',${reason},true),set_config('pos.ref',${ref},true)`;
}
// Set the authenticated actor only for this transaction. Never leave session state in the pool.
export class ContextPg extends PrismaPg {
  async connect() {
    const adapter = await super.connect();
    const begin = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolation) => {
      const tx = await begin(isolation);
      const ctx = requests.getStore();
      if (ctx?.user && ctx.method !== 'GET') {
        try {
          await tx.executeRaw({
            sql: "SELECT set_config('pos.actor',$1,true)",
            args: [ctx.user.id],
            argTypes: [{ scalarType: 'string', arity: 'scalar' }],
          });
        } catch (e) {
          try {
            await tx.executeRaw({ sql: 'ROLLBACK', args: [], argTypes: [] });
          } finally {
            await tx.rollback();
          }
          throw e;
        }
      }
      return tx;
    };
    // A standalone mutation also needs a transaction-local actor for the audit triggers.
    for (const method of ['queryRaw', 'executeRaw'] as const) {
      const direct = adapter[method].bind(adapter);
      adapter[method] = async (query): Promise<any> => {
        if (!requests.getStore()?.user || !/^\s*(INSERT|UPDATE|DELETE)\b/i.test(query.sql))
          return direct(query);
        const tx = await adapter.startTransaction();
        try {
          const result = await tx[method](query);
          await tx.executeRaw({ sql: 'COMMIT', args: [], argTypes: [] });
          await tx.commit();
          return result;
        } catch (e) {
          try {
            await tx.executeRaw({ sql: 'ROLLBACK', args: [], argTypes: [] });
          } finally {
            await tx.rollback();
          }
          throw e;
        }
      };
    }
    return adapter;
  }
}
