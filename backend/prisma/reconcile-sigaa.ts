// Entrada privada: lista JSON de vínculos conferidos pelo campus (userId, matricula, cpf).
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { prisma } from '../src/config/database';
import { validCpf } from '../src/utils/cpf';

async function reconcile() {
  const records = z.array(z.object({
    userId: z.string().min(1),
    matricula: z.string().trim().min(1),
    cpf: z.string().refine(validCpf).transform(value => value.replace(/[.-]/g, '').trim()),
  })).min(1).parse(JSON.parse(await readFile(process.argv[2], 'utf8')));

  if (new Set(records.map(record => record.cpf)).size !== records.length ||
      new Set(records.map(record => record.userId)).size !== records.length ||
      new Set(records.map(record => record.matricula)).size !== records.length) {
    throw new Error('Vínculos duplicados no arquivo.');
  }

  await prisma.$transaction(async tx => {
    for (const [index, record] of records.entries()) {
      const user = await tx.user.findUnique({ where: { id: record.userId }, select: { matricula: true } });
      const stored = user?.matricula;
      if (!stored || (stored !== record.matricula && stored.replace(/[.-]/g, '') !== record.cpf)) {
        throw new Error(`Matrícula divergente na linha ${index + 1}.`);
      }
      if (stored !== record.matricula) {
        await tx.user.update({ where: { id: record.userId }, data: { matricula: record.matricula } });
      }
      const existing = await tx.sigaaIdentity.findUnique({ where: { cpf: record.cpf } });
      if (existing && existing.userId !== record.userId) throw new Error('CPF associado a outra conta.');
      if (!existing) await tx.sigaaIdentity.create({ data: { cpf: record.cpf, userId: record.userId } });
    }
  }, { isolationLevel: 'Serializable', timeout: 120000 });
  console.log(`Vínculos conferidos: ${records.length}.`);
}

reconcile().catch(() => {
  console.error('Reconciliação cancelada. Confira o arquivo, as matrículas e vínculos duplicados.');
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
