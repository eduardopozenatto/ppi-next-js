export function AuthHeroTitle() {
  return (
    <section className="flex w-full max-w-xl flex-col items-center gap-2 text-center lg:items-start lg:text-left">
      <h1 className="text-[var(--color-text)] text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
        LabControl
      </h1>
      <p className="max-w-md text-balance text-base text-[var(--color-text)] sm:text-lg lg:text-xl">
        Estoque e empréstimos do Laboratório de Hardware.
      </p>
    </section>
  );
}
