# O tempo da tela (estações e nuvens) é buscado pelo Supabase, não pela TV nem pela Vercel

A cena da chuva da tela (TV) usa duas fontes de fora: as estações pessoais do **Weather Underground** (chuva medida, temperatura, vento) e o satélite **GOES-East** pela NASA GIBS (as nuvens e a chuva provável). As duas passam a ser buscadas por **Edge Functions do Supabase disparadas pelo `pg_cron`**, no padrão das ADRs 0009 e 0011: `tela-clima-sync` (a cada 30 minutos) e `tela-nuvens-sync` (a cada 10 minutos). Elas gravam o resultado no banco (`monitoramento.tela_clima_estacoes`, `monitoramento.tela_nuvens`) e, no caso das nuvens, a imagem pronta no Storage (bucket público `tela-nuvens`). A rota `/api/tela/boletim` só lê essas tabelas (migration 0018).

Três motivos, todos de 3/12/2026:

- **A cota do Weather Underground é de 1500 pedidos por mês**, e o número de estações vai crescer. Com a busca dentro da rota, cada servidor que roda o app gastava a cota por conta própria (produção, o computador de quem desenvolve, cada instância da Vercel com o cache frio), e o gasto do mês não tinha teto. Agora uma função só pede, no ritmo que cabe na cota (`intervaloDeLeitura`: 80% da cota dividida pelas estações; com 4 estações, de 2h30 em 2h30), e um contador do mês (`monitoramento.tela_cota_wu`) para de pedir ao chegar nela, aconteça o que acontecer.
- **A TV é uma Samsung M75H** (Tizen 8, navegador Chromium 108) com processador fraco. Baixar quatro ladrilhos da NASA e desenhar cada imagem de nuvem (~0,1 s num computador, várias vezes mais na TV) disputaria o processador com o mapa. Agora a TV só mostra um PNG pronto (~210 KB, com o horário no endereço; o navegador guarda).
- **O plano grátis da Vercel tem pouca CPU de função** (4 h por mês, metade já em uso). O Supabase já é pago e as funções de cron já existem.

O cálculo fica em módulos puros e sem dependência em `supabase/functions/_shared/` (`tela-nuvens.ts`, `tela-clima.ts`, `png.ts`). As funções importam esses módulos, e o Jest do app também, para testá-los. O app importa deles só tipos: a frase e a tendência da nuvem continuam no app (`lib/tela/nuvens.ts`). A regra "a área da tela é o município da região" passa a morar no banco (`monitoramento.tela_area`), usada pela rota e pelas duas funções, para a máscara das nuvens e o "dentro do município" das estações baterem com o contorno desenhado.

O PNG é gravado e lido com a compressão nativa do runtime (`CompressionStream`), não com uma biblioteca em JavaScript. Medido: o zlib em JavaScript gastava mais de meio segundo de CPU por imagem, e a Edge Function tem 2 s por execução. Cada volta da `tela-nuvens-sync` faz as imagens que faltam enquanto couber em ~1,1 s de CPU (cada imagem gasta ~0,2 a 0,3 s), e o resto fica para a volta seguinte.

## Considered Options

- **Supabase: Edge Function + `pg_cron`, resultado no banco e no Storage** (escolhido): gasto da cota exato e com teto; a TV não processa; dev e produção leem os mesmos dados.
- **Busca na rota com o cache de dados do Next** (descartado, foi a primeira versão): cada ambiente gasta a cota separado, sem teto; depende do cache da Vercel e da CPU do plano grátis.
- **A TV baixa e desenha as nuvens num Web Worker** (descartado, foi a primeira versão): funciona no navegador da TV, mas gasta processador que é do mapa, e cada TV baixa da NASA por conta própria.
- **A função guarda só o campo de temperatura e a TV desenha** (descartado): arquivo menor, mas devolve o processamento à TV.
