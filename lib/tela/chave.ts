import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * A chave de uma tela (TV que fica ligada sozinha, ADR 0014). O endereço `/tela?chave=<id do usuário>.<segredo>` é a
 * credencial: abrir o endereço entra como o usuário da tela, sem digitar senha com o controle remoto, e se a sessão um
 * dia cair, religar a TV entra de novo. O banco guarda só o hash do segredo, no `app_metadata` do usuário (que só o
 * servidor escreve); trocar ou apagar o hash revoga o endereço.
 *
 * O segredo tem 32 bytes aleatórios: não dá para adivinhar, então um SHA-256 simples basta (não é senha escolhida por
 * gente, que pediria um hash lento).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGREDO = /^[A-Za-z0-9_-]{43}$/; // 32 bytes em base64url, sem preenchimento

export type ChaveTela = { userId: string; segredo: string };

export function hashSegredo(segredo: string): string {
  return createHash("sha256").update(segredo, "utf8").digest("hex");
}

export function gerarChave(userId: string): { chave: string; hash: string } {
  if (!UUID.test(userId)) throw new Error("userId precisa ser um UUID.");
  const segredo = randomBytes(32).toString("base64url");
  return { chave: `${userId.toLowerCase()}.${segredo}`, hash: hashSegredo(segredo) };
}

export function lerChave(valor: string | null | undefined): ChaveTela | null {
  if (!valor) return null;
  const ponto = valor.indexOf(".");
  if (ponto < 0) return null;
  const userId = valor.slice(0, ponto);
  const segredo = valor.slice(ponto + 1);
  if (!UUID.test(userId) || !SEGREDO.test(segredo)) return null;
  return { userId: userId.toLowerCase(), segredo };
}

export function chaveConfere(segredo: string, hashGuardado: unknown): boolean {
  if (typeof hashGuardado !== "string" || !/^[0-9a-f]{64}$/.test(hashGuardado)) return false;
  return timingSafeEqual(Buffer.from(hashSegredo(segredo), "hex"), Buffer.from(hashGuardado, "hex"));
}

/**
 * Quem pode ser usuário de tela: só quem **apenas vê**. O endereço fica no histórico da TV e qualquer um que o copie
 * entra; por isso a tela nunca pode editar, importar nem gerir usuários. Superadmin, ou qualquer papel além de viewer,
 * recusa. Sem papel também recusa (não haveria o que mostrar).
 */
export type Entrada =
  | { ok: true; regiaoId: number | null }
  | { ok: false; motivo: "chave" | "papel" };

export function decidirEntrada(args: {
  segredo: string;
  appMetadata: Record<string, unknown> | undefined;
  papeis: { role: string; regionId: number | null }[];
}): Entrada {
  const meta = args.appMetadata ?? {};
  if (!chaveConfere(args.segredo, meta.tela_chave_hash)) return { ok: false, motivo: "chave" };
  if (meta.is_superadmin === true) return { ok: false, motivo: "papel" };
  if (!args.papeis.length || args.papeis.some(p => p.role !== "viewer")) return { ok: false, motivo: "papel" };

  const regioes = args.papeis.map(p => p.regionId).filter((id): id is number => id !== null);
  const preferida = typeof meta.tela_regiao_id === "number" ? meta.tela_regiao_id : null;
  // A Região escolhida para a tela só vale se ela tiver papel nela; senão, a do primeiro papel.
  const regiaoId = preferida !== null && regioes.includes(preferida) ? preferida : regioes[0] ?? null;
  return { ok: true, regiaoId };
}
