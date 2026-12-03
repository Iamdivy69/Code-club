import type { Prisma } from '@prisma/client';
import { studentAccess } from '../placement/cohort-roster.js';

export const organizer = {
  emailVerified: true, role: { in: ['TEACHER', 'ADMIN', 'SUPER_ADMIN'] },
} satisfies Prisma.UserWhereInput;

export const organizerAccess = { ...studentAccess, ...organizer, practiceAccountRestriction: { is: null } } satisfies Prisma.UserWhereInput;
