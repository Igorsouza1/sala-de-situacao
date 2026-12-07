import ProtectedPage from "@/app/protected/client-page";
import { readOpenRegionId } from "@/lib/api/open-region";
import { parseRegionIdInput } from "@/lib/api/region-id";
import { resolveScope } from "@/lib/api/scope";
import { listAccessibleRegions } from "@/lib/repositories/regionListRepository";
import { notFound, redirect } from "next/navigation";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const requested = parseRegionIdInput(params.regiao_id);
  if (!requested.ok) notFound();

  const scope = await resolveScope({ regiaoId: requested.id });
  if (scope.response?.status === 401) redirect("/sign-in");
  if (scope.response) notFound();

  // O mapa sempre abre numa Região do endereço: sem ela, cada busca do mapa sai sem região, e para quem não tem região fixa
  // (dono da Organização, superadmin) o servidor não sabe qual mostrar e recusa tudo. Volta à última Região aberta, se a
  // pessoa ainda a vê; senão, a do papel; senão, a primeira da lista dela.
  if (requested.id == null) {
    const regions = await listAccessibleRegions(scope.user.id, scope.user.app_metadata?.is_superadmin === true);
    const ids = regions.map((r) => r.id);
    const last = await readOpenRegionId();
    const target = last != null && ids.includes(last) ? last : scope.regiaoId ?? ids[0];
    if (target != null) redirect(`/protected?${withRegion(params, target)}`);
  }

  return (
    <div className="h-full">
      <ProtectedPage regiaoId={requested.id ?? undefined} />
    </div>
  );
}

function withRegion(params: SearchParams, regiaoId: number): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "regiao_id" || value == null) continue;
    for (const v of Array.isArray(value) ? value : [value]) search.append(key, v);
  }
  search.set("regiao_id", String(regiaoId));
  return search.toString();
}
