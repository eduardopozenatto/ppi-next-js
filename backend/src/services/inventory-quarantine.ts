import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';

export function isQuarantineBalanceConflict(error: unknown) {
  return error instanceof Error && error.message.includes('inventory_items_quarantine_balance');
}

type ReturnLine = { id: string; inventoryItemId: string; quantity: number };
type Damage = { loanItemId: string; quantity: number };

export async function restoreReturnedStock(
  tx: Prisma.TransactionClient,
  lines: ReturnLine[],
  damagedItems: Damage[],
) {
  const quantities = new Map(lines.map(line => [line.id, line.quantity]));
  for (const damage of damagedItems) {
    const borrowed = quantities.get(damage.loanItemId);
    if (borrowed === undefined || damage.quantity > borrowed) {
      throw new AppError('Os danos devem pertencer ao empréstimo e respeitar a quantidade emprestada.', 400);
    }
  }

  const damageByLine = new Map(damagedItems.map(damage => [damage.loanItemId, damage.quantity]));
  for (const line of lines) {
    const damagedQuantity = damageByLine.get(line.id) ?? 0;
    await tx.inventoryItem.update({
      where: { id: line.inventoryItemId },
      data: {
        availableQuantity: { increment: line.quantity - damagedQuantity },
        loanedQuantity: { decrement: line.quantity },
        ...(damagedQuantity > 0 && { quarantinedQuantity: { increment: damagedQuantity } }),
      },
    });
    if (damagedQuantity > 0) {
      await tx.loanItem.update({ where: { id: line.id }, data: { damagedQuantity } });
    }
  }
}

type Release = { id: string; inventoryItemId: string; releasedById: string; quantity: number; reason: string };

export async function releaseQuarantinedStock(release: Release) {
  try {
    return await prisma.$transaction(async tx => {
      const record = await tx.quarantineRelease.create({ data: release });
      const { count } = await tx.inventoryItem.updateMany({
        where: { id: release.inventoryItemId, quarantinedQuantity: { gte: release.quantity } },
        data: {
          quarantinedQuantity: { decrement: release.quantity },
          availableQuantity: { increment: release.quantity },
        },
      });
      if (!count) {
        const item = await tx.inventoryItem.findUnique({ where: { id: release.inventoryItemId }, select: { id: true } });
        if (!item) throw new AppError('Item não encontrado.', 404);
        throw new AppError('O saldo em quarentena mudou. Confira a quantidade e tente novamente.', 409);
      }
      return record;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const previous = await prisma.quarantineRelease.findUnique({ where: { id: release.id } });
      if (previous?.inventoryItemId === release.inventoryItemId &&
          previous.releasedById === release.releasedById &&
          previous.quantity === release.quantity && previous.reason === release.reason) {
        return previous;
      }
      throw new AppError('Esta referência de liberação já foi usada.', 409);
    }
    throw error;
  }
}
