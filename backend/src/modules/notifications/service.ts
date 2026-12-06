import { AppError } from '../../errors.js';
import type { Prisma, PrismaClient } from '@prisma/client';

type Notice = { title: string; message: string; link: `/practice/${string}` };

export async function notify(db: Prisma.TransactionClient, recipients: string[], notice: Notice) {
  const unique = [...new Set(recipients)];
  let count = 0;
  for (let index = 0; index < unique.length; index += 1000) {
    const created = await db.practiceNotification.createMany({ data: unique.slice(index, index + 1000).map((userId) => ({ userId, ...notice })) });
    count += created.count;
  }
  return count;
}

const fields = { id: true, title: true, message: true, link: true, createdAt: true, readAt: true } as const;

export function notificationInbox(db: PrismaClient) {
  return {
    async list(userId: string, input: { limit: number; unread: boolean; before?: string }) {
      const cursor = input.before && await db.practiceNotification.findFirst({
        where: { id: input.before, userId }, select: { id: true, createdAt: true },
      });
      if (input.before && !cursor) {
        // A cursor that exists only for another account cannot address a page of this inbox.
        const foreign = await db.practiceNotification.findFirst({ where: { id: input.before }, select: { id: true } });
        if (foreign) return { notifications: [], next: null };
        throw new AppError(400, 'INVALID_NOTIFICATION_CURSOR', 'Refresh notifications to start a new page.');
      }
      const notifications = await db.practiceNotification.findMany({
        where: { userId, ...(input.unread && { readAt: null }), ...(cursor && { OR: [
          { createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ] }) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: input.limit + 1, select: fields,
      });
      return { notifications: notifications.slice(0, input.limit), next: notifications.length > input.limit
        ? notifications[input.limit - 1]!.id : null };
    },
    async count(userId: string) {
      return { count: await db.practiceNotification.count({ where: { userId, readAt: null } }) };
    },
    async read(userId: string, id?: string) {
      // Build the filter explicitly: relying on Prisma to drop `id: undefined` means a caller
      // that forgets validation silently marks the whole inbox as read.
      const scope: Prisma.PracticeNotificationWhereInput = id ? { id } : {};
      await db.practiceNotification.updateMany({ where: { ...scope, userId, readAt: null }, data: { readAt: new Date() } });
      return { ok: true };
    },
  };
}
