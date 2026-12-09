BEGIN;

ALTER TABLE "notifications" ADD COLUMN "loanId" TEXT;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_loanId_fkey"
  FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "notifications_loanId_idx" ON "notifications"("loanId");

-- O pedido e o aviso ao aprovador são gravados na mesma transação e compartilham createdAt.
-- Aprovações e rejeições antigas só são associadas a empréstimos do próprio destinatário.
WITH legacy AS (
  SELECT n.id, n.type, n."userId", n."createdAt",
    CASE WHEN n.type = 'loan_request' THEN
      substring(n.body FROM '^O pedido ([a-z0-9]{8}) aguarda análise (em Pedidos|na aba Aprovações)[.]$')
    ELSE
      substring(n.body FROM '^Seu pedido de empréstimo [(]ID: ([a-z0-9]{8})[)] foi (aprovado|rejeitado)[.]')
    END AS prefix
  FROM notifications n
  WHERE n.type IN ('loan_request', 'approval', 'rejection')
),
matches AS (
  SELECT n.id, min(l.id) AS "loanId"
  FROM legacy n
  JOIN loans l ON left(l.id, 8) = n.prefix
    AND (
      (n.type = 'loan_request' AND l."createdAt" = n."createdAt")
      OR (n.type IN ('approval', 'rejection') AND l."borrowerId" = n."userId" AND l."createdAt" <= n."createdAt")
    )
  GROUP BY n.id
  HAVING count(*) = 1
)
UPDATE notifications n SET "loanId" = m."loanId"
FROM matches m WHERE n.id = m.id;

COMMIT;
