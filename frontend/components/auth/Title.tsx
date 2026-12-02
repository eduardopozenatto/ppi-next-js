export function AuthHeroTitle({ featured = false }: { featured?: boolean }) {
  return (
    <section className="flex w-full max-w-xl flex-col items-center gap-2 text-center lg:items-start lg:text-left">
      <h1 className={featured
        ? "bg-gradient-to-br from-azure-800 to-azure-600 bg-clip-text text-4xl font-semibold leading-tight tracking-tight text-transparent dark:from-azure-300 dark:to-azure-400 sm:text-5xl lg:text-7xl xl:text-8xl"
        : "text-[var(--color-text)] text-3xl font-semibold leading-tight tracking-tight sm:text-4xl"}>
        LabControl
      </h1>
      <p className="max-w-md text-balance text-base text-[var(--color-text)] sm:text-lg lg:text-xl">
        {featured ? <em>Gestão de estoque e empréstimos do laboratório, num só lugar.</em> : "Estoque e empréstimos do Laboratório de Hardware."}
      </p>
    </section>
  );
}
