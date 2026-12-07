import { NextResponse, NextRequest } from "next/server";
import { getAllLayers, resolveRecorte } from "@/lib/service/layerService";
import { parseRecorteParam } from "@/lib/recorte";
import { resolveScope } from "@/lib/api/scope";
import { parseRegiaoIdParam } from "@/lib/api/region-id";

export async function GET(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams;
    const requested = parseRegiaoIdParam(searchParams);
    if (!requested.ok) return NextResponse.json({ error: "ID de região inválido." }, { status: 400 });
    const recorteParam = parseRecorteParam(searchParams);
    if (!recorteParam.ok) return NextResponse.json({ error: "Recorte inválido." }, { status: 400 });
    const scope = await resolveScope({ regiaoId: requested.id });
    if (scope.response) return scope.response;

    try {
        const startDate  = searchParams.get('startDate') ? new Date(searchParams.get('startDate')!) : undefined;
        const endDate    = searchParams.get('endDate')   ? new Date(searchParams.get('endDate')!)   : undefined;
        const minArea    = searchParams.get('minArea')   ? parseFloat(searchParams.get('minArea')!) : undefined;
        const maxArea    = searchParams.get('maxArea')   ? parseFloat(searchParams.get('maxArea')!) : undefined;

        const metadataOnly = searchParams.get('metadataOnly') === 'true';
        // filtro "Onde" (lib/recorte.ts): um recorte que não existe ou não é da pessoa é recusado, nunca vira "a região toda" calado
        const recorte = recorteParam.slug ? await resolveRecorte(recorteParam.slug, scope.tenantId) : null;
        if (recorteParam.slug && !recorte) return NextResponse.json({ error: "Este recorte não existe mais." }, { status: 400 });
        const layers = await getAllLayers(scope.tenantId, startDate, endDate, minArea, maxArea, scope.regiaoId ?? undefined, metadataOnly, recorte?.id);
        const cacheHeader = metadataOnly
            ? 'private, max-age=120, stale-while-revalidate=60'
            : 'private, max-age=600, stale-while-revalidate=300';
        return NextResponse.json(layers, {
            headers: { 'Cache-Control': cacheHeader },
        });
    } catch (error) {
        console.error("Error fetching layers:", error);
        return NextResponse.json({ error: "Failed to fetch layers" }, { status: 500 });
    }
}
