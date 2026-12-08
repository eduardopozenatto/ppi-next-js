"use client";

import { useState, type FormEvent, type ChangeEvent } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { FormCard } from "@/components/Body/FormCard";
import { api, ApiRequestError, BASE_URL } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import { useAuth } from "@/hooks/useAuth";
import { getStaticUrl } from "@/lib/static-url";

export function FirstLoginWelcomeModal() {
  const { user, refreshUser } = useAuth();
  const { addToast } = useToast();

  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email?.endsWith("@primeiro-acesso.invalid") ? "" : user?.email || "");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const address = email.trim().toLowerCase();
  const [phone, setPhone] = useState(user?.phone || "");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState(getStaticUrl(user?.avatarUrl));
  const [loading, setLoading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        setError("O tamanho máximo da imagem é de 2 MB.");
        return;
      }
      setError("");
      setAvatarFile(file);
      setAvatarPreview(URL.createObjectURL(file));
    }
  }

  async function requestCode() {
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Informe um e-mail válido para receber o código.");
      return;
    }
    setSending(true);
    try {
      await api.post("/auth/request-email-change", { newEmail: address });
      setSentTo(address);
      setCode("");
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Não foi possível conectar ao servidor para enviar o código. Tente novamente.");
    } finally {
      setSending(false);
    }
  }

  async function openSession() {
    const current = await refreshUser();
    if (current?.id === user?.id && current && !current.mustCompleteProfile) {
      addToast({ variant: "success", title: "Perfil confirmado", message: "Boas-vindas ao LabControl!" });
      return;
    }
    setError("Seu perfil foi confirmado. Tente carregar a sessão novamente para acessar o sistema.");
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || sending) return;
    setError("");

    if (!confirmed && !name.trim()) {
      setError("Por favor, informe seu nome completo.");
      return;
    }

    if (!confirmed && (address !== sentTo || !/^\d{6}$/.test(code))) {
      setError("Solicite o código para este e-mail e informe os 6 dígitos recebidos.");
      return;
    }

    setLoading(true);
    try {
      if (confirmed) {
        await openSession();
        return;
      }

      try {
        await api.post("/auth/complete-profile", { name: name.trim(), email: address, code, phone: phone.trim() });
      } catch (err) {
        // A confirmação pode ter sido gravada mesmo se a resposta não chegou ao navegador.
        const current = await refreshUser();
        if (current?.id === user?.id && current && !current.mustCompleteProfile && current.email === address) {
          addToast({ variant: "success", title: "Perfil confirmado", message: "Boas-vindas ao LabControl!" });
          return;
        }
        setError(err instanceof ApiRequestError
          ? err.message
          : "Não foi possível confirmar o perfil. Verifique a conexão e tente novamente com o mesmo código.");
        return;
      }
      setConfirmed(true);

      if (avatarFile) {
        try {
          const photo = new FormData();
          photo.append("avatar", avatarFile);
          const response = await fetch(`${BASE_URL}/auth/avatar`, { method: "POST", credentials: "include", body: photo });
          if (!response.ok) throw new Error("Falha no envio da foto.");
        } catch {
          addToast({ variant: "info", title: "Foto de perfil não enviada", message: "Você pode adicioná-la depois em Configurações." });
        }
      }

      await openSession();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[999] flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-6">
      <FormCard className="my-auto w-full max-w-lg">
        <div className="flex w-full flex-col gap-6">
          <div className="text-center">
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-[var(--color-text)]">
              Complete seu perfil
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-subtle)]">
              Sua conta foi criada automaticamente via login institucional (SIGAA/LDAP). Confirme ou atualize suas informações abaixo para facilitar o contato sobre empréstimos e retiradas no laboratório.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error && (
              <div role="alert" className="rounded-xl bg-[var(--color-danger)]/10 p-3 text-sm text-[var(--color-danger)]">
                {error}
              </div>
            )}

            {/* Foto de Perfil */}
            <div className="flex flex-col items-center gap-3">
              <div className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--color-primary)] bg-[var(--color-bg-subtle)] text-2xl font-bold text-[var(--color-primary)] shadow-sm">
                {avatarPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarPreview} alt="Preview" className="h-full w-full object-cover" />
                ) : (
                  <span>{name.trim().charAt(0).toUpperCase() || "U"}</span>
                )}
              </div>
              <label className="focus-within:outline-2 cursor-pointer rounded-lg bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-primary)] transition-colors hover:bg-[var(--color-border)]">
                {avatarFile ? "Alterar foto selecionada" : "Adicionar foto de perfil"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                  disabled={loading || confirmed}
                />
              </label>
            </div>

            <Input
              type="text"
              label="Nome Completo"
              placeholder="Seu nome completo"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              disabled={loading || confirmed}
            />

            <Input
              type="email"
              label="E-mail de Contato"
              placeholder="seu.email@aluno.iffarroupilha.edu.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading || confirmed}
            />

            <Button type="button" variant="secondary" disabled={sending || loading || confirmed} onClick={requestCode}>
              {sending ? "Enviando..." : sentTo && sentTo === address ? "Reenviar código" : "Enviar código por e-mail"}
            </Button>
            {sentTo && sentTo === address && (
              <Input label="Código recebido por e-mail" inputMode="numeric" autoComplete="one-time-code"
                maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))}
                required disabled={loading || sending || confirmed} />
            )}

            <Input
              type="tel"
              label="Telefone / WhatsApp (Opcional)"
              placeholder="(55) 99999-9999"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={loading || confirmed}
            />

            <Button type="submit" className="mt-2 w-full py-3" disabled={loading || sending || (!confirmed && (!sentTo || sentTo !== address || code.length !== 6))}>
              {loading ? "Salvando perfil..." : confirmed ? "Tentar acessar novamente" : "Concluir e Acessar o LabControl"}
            </Button>
          </form>
        </div>
      </FormCard>
    </div>
  );
}
