// A planilha do Formoso (Balneário Municipal), lida pela função formoso-sync: uma aba por ano, pública, exportada em CSV pelo
// Google. Contas puras, sem Deno nem Node: a função usa e o app testa (lib/service/__tests__/planilhaFormoso.test.ts).
//
// Colunas: Pontos de Monitoramento, Data (DD/MM/AAAA), Disco de Secchi vertical (m), Nível da água, Pluviometria (mm),
// Observação. A planilha não mede turbidez. As abas não começam todas na mesma coluna (2023 a 2025 têm uma coluna vazia
// antes): a data é achada em cada linha, e as medidas vêm logo depois dela.

export const PLANILHA_FORMOSO = "1zZvvaEB_CGLH6QgUBsV-CnjzxWS_JII3";
/** a primeira aba no formato de hoje (a de 2019 é de outro ponto, com unidades escritas nas células) */
export const PRIMEIRO_ANO_FORMOSO = 2022;

export const abaDoAno = (ano: number) =>
  `https://docs.google.com/spreadsheets/d/${PLANILHA_FORMOSO}/gviz/tq?tqx=out:csv&sheet=${ano}`;

export interface LeituraFormoso {
  data: string;
  mes: string;
  local: string;
  secchi_vertical: number | null;
  nivel_agua: number | null;
  pluviometria: number | null;
  observacao: string | null;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** DD/MM/AAAA vira AAAA-MM-DD; o resto, null */
function dia(celula: string | undefined): string | null {
  const m = (celula ?? "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** número com vírgula; fora do que a coluna guarda (5 dígitos com 2 decimais), null, para uma célula errada não travar o ano */
function numero(celula: string | undefined, max = 1000): number | null {
  const n = parseFloat((celula ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && Math.abs(n) < max ? n : null;
}

function celulas(linha: string): string[] {
  const saida: string[] = [];
  let atual = "";
  let aspas = false;
  for (const ch of linha) {
    if (ch === '"') aspas = !aspas;
    else if (ch === "," && !aspas) {
      saida.push(atual);
      atual = "";
    } else atual += ch;
  }
  saida.push(atual);
  return saida;
}

/**
 * As leituras de uma aba. Só ficam as do próprio ano: o Google devolve a primeira aba quando a do ano pedido não existe, e
 * assim ela não entra duas vezes. Dia pré-preenchido sem nenhuma medida fica de fora.
 */
export function leiturasDaAba(csv: string, ano: number): LeituraFormoso[] {
  if (csv.trim().startsWith("<")) return [];
  const leituras: LeituraFormoso[] = [];
  for (const linha of csv.trim().split(/\r?\n/).slice(1)) {
    const c = celulas(linha);
    const i = c.findIndex((x) => dia(x) !== null);
    if (i < 0) continue;
    const data = dia(c[i])!;
    if (Number(data.slice(0, 4)) !== ano) continue;
    const secchi_vertical = numero(c[i + 1]);
    const nivel_agua = numero(c[i + 2], 100_000);
    const pluviometria = numero(c[i + 3]);
    const observacao = c[i + 4]?.trim() || null;
    if (secchi_vertical === null && nivel_agua === null && pluviometria === null && !observacao) continue;
    leituras.push({
      data,
      mes: MESES[Number(data.slice(5, 7)) - 1],
      local: "Balneário Municipal",
      secchi_vertical,
      nivel_agua,
      pluviometria,
      observacao,
    });
  }
  return leituras;
}
