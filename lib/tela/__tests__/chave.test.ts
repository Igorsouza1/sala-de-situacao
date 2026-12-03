import { chaveConfere, decidirEntrada, gerarChave, hashSegredo, lerChave } from "@/lib/tela/chave";

const USER = "6f1c2a9e-3b4d-4e5f-8a7b-1c2d3e4f5a6b";

describe("chave da tela", () => {
  it("gera uma chave que se lê de volta e confere com o hash", () => {
    const { chave, hash } = gerarChave(USER);
    const lida = lerChave(chave);
    expect(lida?.userId).toBe(USER);
    expect(chaveConfere(lida!.segredo, hash)).toBe(true);
  });

  it("cada chave é nova", () => {
    expect(gerarChave(USER).chave).not.toBe(gerarChave(USER).chave);
  });

  it("recusa formatos errados", () => {
    expect(lerChave(null)).toBeNull();
    expect(lerChave("")).toBeNull();
    expect(lerChave(USER)).toBeNull();
    expect(lerChave(`nao-e-uuid.${"a".repeat(43)}`)).toBeNull();
    expect(lerChave(`${USER}.curto`)).toBeNull();
    expect(lerChave(`${USER}.${"a".repeat(42)}!`)).toBeNull();
  });

  it("não confere com outro segredo, hash ausente ou malformado", () => {
    const { hash } = gerarChave(USER);
    expect(chaveConfere("a".repeat(43), hash)).toBe(false);
    expect(chaveConfere("a".repeat(43), undefined)).toBe(false);
    expect(chaveConfere("a".repeat(43), "abc")).toBe(false);
  });
});

describe("decidirEntrada", () => {
  const segredo = "s".repeat(43);
  const meta = { tela_chave_hash: hashSegredo(segredo) };

  it("entra quem só vê, na Região do primeiro papel", () => {
    expect(decidirEntrada({ segredo, appMetadata: meta, papeis: [{ role: "viewer", regionId: 3 }, { role: "viewer", regionId: 5 }] }))
      .toEqual({ ok: true, regiaoId: 3 });
  });

  it("usa a Região escolhida para a tela quando a pessoa tem papel nela", () => {
    const papeis = [{ role: "viewer", regionId: 3 }, { role: "viewer", regionId: 5 }];
    expect(decidirEntrada({ segredo, appMetadata: { ...meta, tela_regiao_id: 5 }, papeis })).toEqual({ ok: true, regiaoId: 5 });
    expect(decidirEntrada({ segredo, appMetadata: { ...meta, tela_regiao_id: 9 }, papeis })).toEqual({ ok: true, regiaoId: 3 });
  });

  it("recusa chave errada ou revogada", () => {
    expect(decidirEntrada({ segredo: "x".repeat(43), appMetadata: meta, papeis: [{ role: "viewer", regionId: 3 }] }))
      .toEqual({ ok: false, motivo: "chave" });
    expect(decidirEntrada({ segredo, appMetadata: {}, papeis: [{ role: "viewer", regionId: 3 }] }))
      .toEqual({ ok: false, motivo: "chave" });
  });

  it("recusa quem pode mais do que ver, superadmin ou sem papel", () => {
    expect(decidirEntrada({ segredo, appMetadata: meta, papeis: [{ role: "viewer", regionId: 3 }, { role: "editor", regionId: 5 }] }))
      .toEqual({ ok: false, motivo: "papel" });
    expect(decidirEntrada({ segredo, appMetadata: { ...meta, is_superadmin: true }, papeis: [{ role: "viewer", regionId: 3 }] }))
      .toEqual({ ok: false, motivo: "papel" });
    expect(decidirEntrada({ segredo, appMetadata: meta, papeis: [] })).toEqual({ ok: false, motivo: "papel" });
  });
});
