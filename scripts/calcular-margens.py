"""
Onde a terra chega ao rio: as margens de rio e as nascentes de Bonito que o CAR diz que deveriam ter mata e não têm, fazenda por
fazenda, com o passeio que fica rio abaixo de cada uma. É a fase 2 do turvamento (a fase 1 é a previsão no Formoso).

Lê o banco local (o PostGIS do IHP, só leitura) e grava lib/tela/dados/margens.json, que a /tela mostra na cena "Margens sem
mata". O cálculo pesado fica aqui; a tela só lê um arquivo pequeno.

    PG_LOCAL_URL=postgresql://usuario:senha@localhost:5432/IHP python scripts/calcular-margens.py

Como se conta:
  - margem que deveria ter mata: as áreas de preservação de rio e de nascente que o próprio imóvel declarou no CAR
    (car.apps, temas com "Rios" ou "Nascentes"), só imóveis ativos ou pendentes (car.area_imovel), dentro de Bonito;
  - sem mata: o que dessas áreas não está na vegetação nativa declarada do mesmo imóvel (car.vegetacao_nativa). Tiramos os fiapos
    que só existem porque as duas camadas foram desenhadas à mão (abre 6 m para dentro e volta) e os pedaços menores que
    MENOR_PEDACO_HA;
  - rio abaixo: cada pedaço vai para o trecho de rio da ANA mais perto (relevo_geologia.ana_trechos_drenagem_bho6) e, pela
    codificação de Otto Pfafstetter, sabemos quais passeios com água (hidrografia_bonito.balnearios_passeios) ficam abaixo dele;
  - encosta: a declividade média do pedaço com 60 m em volta (Copernicus 30 m), porque terra em encosta desce mais.

Ordem: as fazendas com mais margem sem mata que desce para algum passeio, com a encosta pesando (cada 20% de declividade média
conta como mais um hectare por hectare). Só entram na tela as primeiras FAZENDAS_NA_TELA.
"""

import json
import os
import sys
from datetime import date

import psycopg2

MENOR_PEDACO_HA = 0.3
# a margem só conta se há um rio ou córrego conhecido ao lado dela (hidrografia_bonito.rios_combinados): o CAR desenha
# áreas de preservação longe de qualquer curso d'água (nascente mal posta, córrego que não existe no mapa), que na tela
# apareceriam no meio do pasto. A folga cobre o rio da ANA traçado na escala de 1:100 mil, que corre deslocado
PERTO_DO_RIO_M = 50
FAZENDAS_NA_TELA = 5
SAIDA = os.path.join(os.path.dirname(__file__), "..", "lib", "tela", "dados", "margens.json")

SQL_PEDACOS = """
with bonito as (select geom g from hidrografia_bonito.limite_bonito limit 1),
imovel as (
  select distinct on (i.cod_imovel) i.cod_imovel, i.nome_fazenda, i.num_area
  from car.area_imovel i, bonito b
  where st_intersects(i.geom, b.g) and i.ind_status in ('AT', 'PE')
  order by i.cod_imovel, i.id
),
app as (
  select a.cod_imovel, st_union(st_makevalid(a.geom)) g
  from car.apps a join imovel using (cod_imovel)
  where a.nom_tema ~ '(Rios|Nascentes)'
  group by 1
),
mata as (
  select v.cod_imovel, st_union(st_makevalid(v.geom)) g
  from car.vegetacao_nativa v join imovel using (cod_imovel)
  group by 1
),
falta as (
  select app.cod_imovel,
         st_area(st_transform(st_intersection(app.g, b.g), 31981)) / 1e4 as app_ha,
         st_buffer(st_buffer(st_transform(st_intersection(coalesce(st_difference(app.g, mata.g), app.g), b.g), 31981), -6), 6) g
  from app left join mata using (cod_imovel), bonito b
),
pedaco as (
  select f.cod_imovel, f.app_ha, (st_dump(f.g)).geom g from falta f where not st_isempty(f.g)
)
select p.cod_imovel, p.app_ha, st_area(p.g) / 1e4 as ha,
       st_asgeojson(st_transform(st_simplifypreservetopology(p.g, 4), 4326), 5) as geojson,
       t.cobacia, t.cocursodag,
       -- os ladrilhos de cada município não se alinham: a média sai da soma e da contagem de cada um
       (select sum((s).sum) / nullif(sum((s).count), 0) from (
          select st_summarystats(st_clip(r.rast, st_buffer(p.g, 60))) s
            from relevo_geologia.copernicus_dem30_declividade_pct r
           where st_intersects(r.rast, st_buffer(p.g, 60))) x) as declividade
from pedaco p
cross join lateral (
  select t.cobacia, t.cocursodag from relevo_geologia.ana_trechos_drenagem_bho6 t
  order by t.geom <-> st_transform(st_pointonsurface(p.g), 4674) limit 1
) t
where st_area(p.g) >= %(menor)s * 1e4
  and exists (
    select 1 from hidrografia_bonito.rios_combinados r
    where r.geom && st_transform(st_expand(p.g, %(perto)s), 4674) and st_dwithin(st_transform(r.geom, 31981), p.g, %(perto)s))
"""

SQL_IMOVEIS = """
with bonito as (select geom g from hidrografia_bonito.limite_bonito limit 1)
select distinct on (i.cod_imovel) i.cod_imovel, i.nome_fazenda, i.num_area
from car.area_imovel i, bonito b
where st_intersects(i.geom, b.g) and i.ind_status in ('AT', 'PE')
order by i.cod_imovel, i.id
"""

# as estradas de terra que cruzam rio em Bonito: um lugar por travessia (as fontes se repetem: os pontos a menos de 150 m viram um)
SQL_TRAVESSIAS = """
with bonito as (select geom g from hidrografia_bonito.limite_bonito limit 1),
terra as (
  select e.geom from estradas.bonito_todas e, bonito b
  where st_intersects(e.geom, b.g) and (
    (e.fonte = 'OSM' and e.classe in ('track', 'unclassified', 'service', 'tertiary', 'residential')
       and coalesce(e.superficie, 'unpaved') in ('unpaved', 'ground', 'dirt', 'compacted', 'earth', 'gravel', 'fine_gravel', 'sand'))
    or (e.fonte like 'IBGE%%' and e.superficie like 'Revestimento%%')
    or (e.fonte like 'DNIT%%' and e.superficie in ('LEN', 'IMP'))
    or e.fonte like 'Microsoft%%')
),
rio as (select r.geom from hidrografia_bonito.rios_combinados r, bonito b where st_intersects(r.geom, b.g)),
cruza as (
  select (st_dump(st_intersection(t.geom, r.geom))).geom p from terra t join rio r on st_intersects(t.geom, r.geom)
),
grupo as (
  select st_clusterdbscan(st_transform(p, 31981), 150, 1) over () k, p from cruza where geometrytype(p) = 'POINT'
),
lugar as (select k, st_centroid(st_collect(p)) p from grupo group by k)
select st_x(l.p), st_y(l.p), t.cobacia, t.cocursodag,
       (select i.cod_imovel from car.area_imovel i where st_intersects(i.geom, l.p) and i.ind_status in ('AT', 'PE') limit 1)
from lugar l
cross join lateral (
  select t.cobacia, t.cocursodag from relevo_geologia.ana_trechos_drenagem_bho6 t order by t.geom <-> l.p limit 1
) t
"""

# os rios e córregos em volta da fazenda, para o mapa da vez dela: a TV só desenha os rios com nome, e a maior parte das margens
# fica em córrego. Recortados na caixa da vez e simplificados
SQL_AGUA = """
with caixa as (select st_makeenvelope(%(x0)s, %(y0)s, %(x1)s, %(y1)s, 4674) g)
select st_asgeojson(st_multi(st_collectionextract(st_collect(
         st_simplifypreservetopology(st_intersection(r.geom, c.g), 0.00012)), 2)), 5)
from hidrografia_bonito.rios_combinados r, caixa c
where r.geom && c.g
"""

# o contorno das fazendas que entram na tela, simplificado (o mapa acende a fazenda da vez)
SQL_CONTORNOS = """
select distinct on (cod_imovel) cod_imovel, st_asgeojson(st_simplifypreservetopology(st_transform(geom, 4326), 0.0001), 5),
       st_x(st_transform(st_pointonsurface(geom), 4326)), st_y(st_transform(st_pointonsurface(geom), 4326))
from car.area_imovel where cod_imovel = any(%(cods)s) order by cod_imovel, id
"""

# os passeios com água (sem as grutas secas) perto de um rio, de Bonito e dos vizinhos (o Rio da Prata fica em Jardim)
SQL_PASSEIOS = """
select p.nome, p.rio_proximo, t.cobacia, t.cocursodag
from hidrografia_bonito.balnearios_passeios p
cross join lateral (
  select t.cobacia, t.cocursodag from relevo_geologia.ana_trechos_drenagem_bho6 t order by t.geom <-> p.geom limit 1
) t
where p.tipo_nome <> 'Sem atividade na água' and p.rio_proximo_dist_m < 1500
"""


def rio_abaixo(pedaco, passeio):
    """o passeio fica rio abaixo do pedaço (Otto Pfafstetter: o curso do passeio contém o trecho do pedaço, mais acima)"""
    return pedaco["cobacia"].startswith(passeio["cocursodag"]) and pedaco["cobacia"] >= passeio["cobacia"]


def main():
    url = os.environ.get("PG_LOCAL_URL")
    if not url:
        sys.exit("Falta PG_LOCAL_URL (o banco local do IHP)")
    con = psycopg2.connect(url)
    con.set_session(readonly=True)
    cur = con.cursor()

    cur.execute(SQL_IMOVEIS)
    imoveis = {cod: {"nome": nome, "ha": ha} for cod, nome, ha in cur.fetchall()}

    cur.execute(SQL_PASSEIOS)
    passeios = [dict(zip(["nome", "rio", "cobacia", "cocursodag"], r)) for r in cur.fetchall()]

    cur.execute(SQL_PEDACOS, {"menor": MENOR_PEDACO_HA, "perto": PERTO_DO_RIO_M})
    pedacos = [dict(zip(["cod", "app_ha", "ha", "geojson", "cobacia", "cocursodag", "declividade"], r)) for r in cur.fetchall()]

    cur.execute(SQL_TRAVESSIAS)
    travessias = [dict(zip(["lon", "lat", "cobacia", "cocursodag", "cod"], r)) for r in cur.fetchall()]
    travessias_acima = [t for t in travessias if any(rio_abaixo(t, x) for x in passeios)]

    fazendas = {}
    for p in pedacos:
        abaixo = [x for x in passeios if rio_abaixo(p, x)]
        f = fazendas.setdefault(p["cod"], {"cod": p["cod"], "app_ha": p["app_ha"], "ha": 0.0, "peso": 0.0, "decl": 0.0, "pedacos": [], "passeios": {}})
        f["ha"] += p["ha"]
        f["decl"] += (p["declividade"] or 0) * p["ha"]
        if abaixo:
            f["peso"] += p["ha"] * (1 + (p["declividade"] or 0) / 20)
        for x in abaixo:
            # o passeio mais perto rio abaixo tem o código mais alto (fica mais acima no curso): é o que a tela cita primeiro
            atual = f["passeios"].get(x["nome"])
            if atual is None or x["cobacia"] > atual[1]:
                f["passeios"][x["nome"]] = (x["rio"], x["cobacia"])
        f["pedacos"].append(json.loads(p["geojson"]))

    total_ha = sum(f["ha"] for f in fazendas.values())
    com_passeio = [f for f in fazendas.values() if f["peso"] > 0]
    ordem = sorted(com_passeio, key=lambda f: -f["peso"])
    na_tela = ordem[:FAZENDAS_NA_TELA]

    cur.execute(SQL_CONTORNOS, {"cods": [f["cod"] for f in na_tela]})
    linhas = cur.fetchall()
    contornos = {cod: json.loads(g) for cod, g, _, _ in linhas}
    # um ponto dentro da fazenda, para o número dela no mapa (no meio da caixa ele pode cair fora)
    centros = {cod: [round(x, 5), round(y, 5)] for cod, _, x, y in linhas}

    def agua(f):
        """os cursos d'água na caixa da vez da fazenda (as margens e as travessias, com uma folga maior que a do enquadramento)"""
        coords = [c for g in f["pedacos"] for anel in (g["coordinates"] if g["type"] == "Polygon" else [a for pol in g["coordinates"] for a in pol]) for c in anel]
        coords += [[t["lon"], t["lat"]] for t in travessias_acima if t["cod"] == f["cod"]]
        x0, y0 = min(c[0] for c in coords), min(c[1] for c in coords)
        x1, y1 = max(c[0] for c in coords), max(c[1] for c in coords)
        folga = max(0.012, 0.5 * max(x1 - x0, y1 - y0))
        cur.execute(SQL_AGUA, {"x0": x0 - folga, "y0": y0 - folga, "x1": x1 + folga, "y1": y1 + folga})
        g = cur.fetchone()[0]
        return json.loads(g) if g else None

    aguas = {f["cod"]: agua(f) for f in na_tela}
    con.close()

    def saida(f):
        im = imoveis.get(f["cod"], {})
        decl = f["decl"] / f["ha"] if f["ha"] else 0
        # os passeios abaixo, do mais perto ao mais longe; o rio que recebe a terra é o do passeio mais perto
        passeios = sorted(f["passeios"], key=lambda n: (-int(f["passeios"][n][1].ljust(15, "0")), n))
        coords = [c for g in f["pedacos"] for anel in (g["coordinates"] if g["type"] == "Polygon" else [a for pol in g["coordinates"] for a in pol]) for c in anel]
        lons, lats = [c[0] for c in coords], [c[1] for c in coords]
        return {
            "cod": f["cod"],
            "nome": im.get("nome") or None,
            "semMataHa": round(f["ha"], 1),
            "margemHa": round(f["app_ha"], 1),
            "declividade": round(decl, 1),
            "rio": f["passeios"][passeios[0]][0] if passeios else None,
            "passeios": passeios,
            "caixa": [round(min(lons), 5), round(min(lats), 5), round(max(lons), 5), round(max(lats), 5)],
            "contorno": contornos.get(f["cod"]),
            "centro": centros.get(f["cod"]),
            "agua": aguas.get(f["cod"]),
            "travessias": [[round(t["lon"], 5), round(t["lat"], 5)] for t in travessias_acima if t["cod"] == f["cod"]],
            "areas": {"type": "MultiPolygon", "coordinates": [pol for g in f["pedacos"] for pol in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"])]},
        }

    resultado = {
        "calculadoEm": date.today().isoformat(),
        "fonte": "CAR (áreas de preservação e vegetação nativa declaradas), trechos de rio da ANA e declividade Copernicus",
        "semMataHa": round(total_ha, 1),
        "fazendasComFalta": len(fazendas),
        "fazendasAcimaDePasseio": len(com_passeio),
        "semMataAcimaDePasseioHa": round(sum(f["ha"] for f in com_passeio if f["peso"] > 0), 1),
        "travessias": len(travessias),
        "travessiasAcimaDePasseio": len(travessias_acima),
        "fazendas": [saida(f) for f in na_tela],
    }
    os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
    with open(SAIDA, "w", encoding="utf-8") as arq:
        json.dump(resultado, arq, ensure_ascii=False, separators=(",", ":"))
        arq.write("\n")
    print(f"{len(travessias)} travessias de estrada de terra, {len(travessias_acima)} acima de passeio")
    print(f"{len(pedacos)} pedaços, {len(fazendas)} fazendas, {total_ha:.0f} ha sem mata; {len(com_passeio)} acima de passeio")
    for f in ordem[:15]:
        s = saida(f)
        print(f"  {s['nome']}: {len(s['travessias'])} travessias, {s['semMataHa']} ha de {s['margemHa']} ha, decl {s['declividade']}%, peso {f['peso']:.1f}, {s['rio']}, {len(s['passeios'])} passeios: {', '.join(s['passeios'][:4])}")
    print(f"gravado {os.path.normpath(SAIDA)} ({os.path.getsize(SAIDA) / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
