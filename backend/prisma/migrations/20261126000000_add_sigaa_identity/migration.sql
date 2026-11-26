CREATE TABLE "sigaa_identities" (
    "cpf" VARCHAR(11) PRIMARY KEY CHECK ("cpf" ~ '^[0-9]{11}$'),
    "userId" TEXT NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
