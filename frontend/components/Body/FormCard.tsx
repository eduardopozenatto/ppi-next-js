import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface FormCardProps {
  children: ReactNode;
  className?: string;
}

export function FormCard({ children, className }: FormCardProps) {
  return (
    <section
      className={cn(
        "flex w-full max-w-md flex-col gap-5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-5 sm:p-7",
        className
      )}
    >
      {children}
    </section>
  );
}
