import { notFound, redirect } from "next/navigation";
import { parseRegionIdInput } from "@/lib/api/region-id";
import { resolveScope } from "@/lib/api/scope";
import { regiaoPadraoDaTela } from "@/lib/repositories/telaRepository";
import { TelaTV } from "@/components/tela/TelaTV";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "GEO PRISMA · Tela",
  // sem ícone, o navegador pede /favicon.ico (que não existe) a cada abertura e cada recarga; este é o logo que o rodapé já baixa
  icons: { icon: "/logo-01.jpeg" },
};

// A tela (TV que fica ligada sozinha). Versão de teste: entra com a sessão de quem abriu o endereço; a entrada pela chave da TV
// (lib/tela/chave.ts, sem digitar senha com o controle remoto) vem depois. Sem `regiao_id`, abre a região de Bonito se a pessoa a vê.
export default async function Page({ searchParams }: { searchParams: Promise<{ regiao_id?: string | string[] }> }) {
  const { regiao_id } = await searchParams;
  const pedido = parseRegionIdInput(regiao_id);
  if (!pedido.ok) notFound();

  const scope = await resolveScope({ regiaoId: pedido.id });
  if (scope.response?.status === 401) redirect("/sign-in");
  if (scope.response) notFound();

  // quem só vê algumas regiões recebe a primeira delas do escopo; quem vê todas (dono, superadmin), a de Bonito
  const regiaoId = pedido.id
    ?? scope.regiaoId
    ?? await regiaoPadraoDaTela(scope.tenantId, scope.user.app_metadata?.is_superadmin === true);
  if (regiaoId == null) notFound();

  return <TelaTV regiaoId={regiaoId} />;
}
