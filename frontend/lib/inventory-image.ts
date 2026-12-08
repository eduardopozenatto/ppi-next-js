import { BASE_URL } from "@/lib/api/client";

export const inventoryImageTypes = "image/jpeg,image/png,image/webp,image/gif";

export function inventoryImageError(file: File) {
  if (!inventoryImageTypes.split(",").includes(file.type)) return "Use uma imagem JPEG, PNG, WebP ou GIF.";
  if (file.size > 5 * 1024 * 1024) return "A imagem deve ter no máximo 5 MB.";
  if (!file.size) return "O arquivo selecionado está vazio.";
  return null;
}

export async function uploadInventoryImage(itemId: string, file: File) {
  const body = new FormData();
  body.append("image", file);
  const response = await fetch(`${BASE_URL}/inventory/${encodeURIComponent(itemId)}/image`, {
    method: "POST", credentials: "include", body,
  }).catch(() => {
    throw new Error("Não foi possível conectar para enviar a foto. Tente novamente.");
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || "Não foi possível enviar a foto. Tente novamente.");
  }
}
