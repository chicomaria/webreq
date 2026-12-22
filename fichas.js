// Recipe sheets (collection `fichas`) and the ingredient price list (`ingredientes`), shared by
// pratos.html, cocktails.html and the Preços tab of fornecedores.html.
// fichasComuns(S, render): S holds { db, fichas: [], ing: Map, prod: Map (order articles), sel }, render() redraws the page.
// An ingredient linked to an order article (field artigo) takes that article's price (precos.js): one price for both.

const pctTxt = (p) => p == null ? "" : Math.round(p * 100) + "%";
const UNIDADES = [["Kg", "Kg"], ["L", "L"], ["un", "un"]];
const TIPOS_FICHA = [["prato", "Prato"], ["cocktail", "Cocktail"]];
const paginaFicha = (f) => (f.tipo === "cocktail" ? "cocktails.html#" : "pratos.html#") + encodeURIComponent(f.id);

// quantity as the kitchen and the bar read it: cL, g, units, or the written measure ("q.b.", "8 a 10 folhas")
function medidaTxt(r, i) {
  if (r.medida) return r.medida;
  if (r.qtd == null) return "?";
  const u = (i && i.unidade || "").toLowerCase();
  if (u === "l") return fmtNum(r.qtd * 100, 1) + " cL";
  if (u === "kg") return fmtNum(r.qtd * 1000, 0) + " g";
  return fmtNum(r.qtd);
}
// numbered steps written one per line ("1. Encher…")
const passos = (t) => String(t || "").split("\n").map((x) => x.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean);

function fichasComuns(S, render) {
  if (!S.prod) S.prod = new Map();
  // an ingredient's price: its article's, converted to the ingredient's unit, else its own
  // (semConversao: linked, but the article is sold in a unit that does not convert, e.g. by the piece and counted by the kg)
  function precoIng(i) {
    const a = i && i.artigo ? S.prod.get(i.artigo) : null;
    if (i && i.artigo && !a) return { preco: i.preco ?? null, artigo: null };
    // aproveitamento (0–1): the usable part of what is bought (pomegranate seeds, juice from the fruit), so the article's price ÷ it
    const ap = Number(i && i.aproveitamento) > 0 && Number(i.aproveitamento) <= 1 ? Number(i.aproveitamento) : 1;
    // a juice counted in L from fruit bought by the kg (or the other way): 1 L taken as 1 kg
    const troca = { kg: "L", l: "Kg" }[normP(i && i.unidade)];
    if (a) { const v = precoArtigoPor(a, i.unidade) ?? (ap < 1 && troca ? precoArtigoPor(a, troca) : null); return v != null ? { preco: v / ap, artigo: a } : { preco: i.preco ?? null, artigo: a, semConversao: true }; }
    return { preco: i ? i.preco ?? null : null, artigo: null };
  }
  // a sheet line: {art: order article id, un, qtd, ap (aproveitamento)} since 2026-12-22, or the older {ing: ingredient id}
  // (now only the house preparations and what has no article). Gives the name, unit and price of what the line uses.
  function item(r) {
    if (r && r.art) {
      const a = S.prod.get(r.art);
      if (!a) return { nome: r.art + " (artigo apagado)", unidade: r.un || "", preco: null, artigo: null, falta: true };
      return { nome: a.nome, unidade: r.un || "", ...precoIng({ artigo: r.art, unidade: r.un, aproveitamento: r.ap }) };
    }
    const i = r && S.ing.get(r.ing);
    if (!i) return { nome: (r && r.ing || "?") + " (apagado)", unidade: "", preco: null, artigo: null, falta: true };
    return { nome: i.nome, unidade: i.unidade || "", ing: i, ...precoIng(i) };
  }
  // names offered when adding a line: every order article, then the house preparations (ingredients with no article)
  const soltosIng = () => [...S.ing].filter(([, i]) => !(i.artigo && S.prod.get(i.artigo)));
  const nomesLinha = () => [...new Set([...[...S.prod.values()].map((p) => p.nome), ...soltosIng().map(([, i]) => i.nome)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
  const fornIng = (i) => { const x = precoIng(i); return x.artigo ? x.artigo.fornecedor || "" : i.fornecedor || ""; };
  // cost of a sheet; a line with a written measure and no number ("q.b.") is not missing
  function custo(f) {
    let total = 0, falta = 0;
    for (const r of f.ingredientes || []) {
      const x = item(r), pr = x.preco;
      if (r.qtd == null && r.medida) continue;
      if (x.falta || pr == null || r.qtd == null) { falta++; continue; }
      total += r.qtd * pr;
    }
    const dose = f.doses ? total / f.doses : total;
    return { total, dose, falta, pct: f.pvp ? dose / f.pvp : null, sugerido: Math.ceil(dose * 3) };
  }
  const gravarFicha = (f, patch) => { const { id, ...d } = f; return S.db.collection("fichas").doc(id).set({ ...d, ...patch }); };
  const abrir = (f) => { S.sel = f.id; render(); window.scrollTo(0, 0); };

  // detail of one sheet: costs, ingredient lines (tap to change) and the method
  function viewFicha(f, { voltar, acoes } = {}) {
    const frag = document.createDocumentFragment();
    const k = custo(f), cocktail = f.tipo === "cocktail";
    frag.append(h("div", { class: "tools" }, h("button", { class: "btn", onclick: () => { S.sel = null; render(); } }, voltar || "‹ Voltar"),
      h("span", { style: "flex:1" }), acoes || null, h("button", { class: "btn", onclick: () => editarFicha(f) }, "Editar dados")));
    frag.append(h("div", { class: "card fhead" },
      h("div", { class: "s", style: "color:var(--muted);font-size:13px", text: [cocktail ? "Cocktail" : f.categoria, (f.doses || 1) + (f.doses > 1 ? " doses" : " dose")].filter(Boolean).join(" · ") }),
      h("h2", { text: f.nome }),
      h("div", { class: "kpis" },
        h("div", { class: "kpi" }, h("b", { text: eur(k.total) }), h("span", { text: "Custo receita" })),
        h("div", { class: "kpi" }, h("b", { text: eur(k.dose) }), h("span", { text: "Custo por dose" })),
        h("div", { class: "kpi" }, h("b", { text: f.pvp ? eur(f.pvp) : "—" }), h("span", { text: "PVP" + (f.pvp ? " · " + pctTxt(k.pct) : "") })),
        h("div", { class: "kpi" }, h("b", { text: k.dose ? eur(k.sugerido, 0) : "—" }), h("span", { text: "PVP sugerido (×3)" }))),
      f.obs ? h("p", { class: "note", style: "margin:2px 0 0", text: f.obs }) : null));
    frag.append(h("h2", { class: "sec" }, "Ingredientes", h("small", { text: "toque numa linha para mudar" })));
    const tb = h("tbody");
    (f.ingredientes || []).forEach((r, idx) => {
      const i = item(r), pr = i.preco;
      const tot = pr != null && r.qtd != null ? r.qtd * pr : null;
      tb.append(h("tr", { class: "tap", onclick: () => editarLinha(f, idx) },
        h("td", {}, i.nome, r.ap && r.ap < 1 ? h("small", { class: "nt", text: " aprov. " + Math.round(r.ap * 100) + "%" }) : null, r.nota ? h("small", { class: "nt", text: " " + r.nota }) : null),
        h("td", { class: "n" }, r.qtd == null ? (r.medida ? r.medida : h("span", { class: "falta", text: "?" })) : fmtNum(r.qtd)), h("td", { text: i.unidade || "" }),
        h("td", { class: "n" }, pr == null ? h("span", { class: "falta", text: "sem preço" }) : eur(pr)), h("td", { class: "n", text: tot == null ? "—" : eur(tot) })));
    });
    const tbl = h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", { text: "Ingrediente" }), h("th", { class: "n", text: "Qtd" }), h("th", { text: "Un" }), h("th", { class: "n", text: "Preço" }), h("th", { class: "n", text: "Total" }))),
      tb, h("tfoot", {}, h("tr", {}, h("td", { colspan: 4, text: "Total" + (k.falta ? " (" + k.falta + " sem preço ou quantidade)" : "") }), h("td", { class: "n", text: eur(k.total) }))));
    frag.append(h("div", { class: "card scroll" }, (f.ingredientes || []).length ? tbl : h("div", { class: "empty", text: "Ainda sem ingredientes." })));
    frag.append(h("div", { class: "tools" }, h("button", { class: "btn", onclick: () => editarLinha(f, -1) }, "+ Artigo"),
      h("span", { class: "note", text: "Os preços vêm dos artigos das Encomendas. Mudar o preço numa linha muda-o no artigo." })));
    frag.append(h("h2", { class: "sec" }, cocktail ? "Método" : "Preparação", h("button", { class: "btn", onclick: () => editarPrep(f) }, "Editar")));
    frag.append(h("div", { class: "card" }, f.preparacao ? h("pre", { class: "prep", text: f.preparacao }) : h("div", { class: "empty", text: "Sem preparação escrita." })));
    return frag;
  }

  function camposFicha(tipo) {
    const comuns = [{ k: "nome", label: "Nome" }, { k: "tipo", label: "Tipo", tipo: "select", opcoes: TIPOS_FICHA }];
    if (tipo === "cocktail") return [...comuns, { k: "autor", label: "Cocktail de autor (desmarcado é clássico)", tipo: "check" },
      { k: "pvp", label: "PVP (€)", tipo: "number" }, { k: "copo", label: "Copo" }, { k: "guarnicao", label: "Guarnição" },
      { k: "historia", label: "História", tipo: "textarea", rows: 3 }, { k: "dicas", label: "Dicas (uma por linha)", tipo: "textarea", rows: 3 },
      { k: "obs", label: "Observações", tipo: "textarea" }];
    return [...comuns, { k: "categoria", label: "Secção da carta", lista: "cats", dica: "Sustento, Paparicos, Comedeirices ou Lambarices" },
      { k: "atual", label: "Prato da carta atual", tipo: "check" },
      { k: "doses", label: "N.º de doses que a receita rende", tipo: "number" }, { k: "pvp", label: "PVP (€)", tipo: "number" },
      { k: "obs", label: "Observações", tipo: "textarea" }];
  }
  // cocktails are one dose with no menu section; a sheet turned from cocktail into dish loses "Coquetéis"
  const porTipo = (d, antes = {}) => d.tipo === "cocktail" ? { ...d, categoria: "Coquetéis", doses: 1 }
    : { ...d, categoria: d.categoria ?? (antes.tipo === "cocktail" ? "" : antes.categoria || ""), doses: d.doses || 1 };
  const outraPagina = (a, b) => (a === "cocktail") !== (b === "cocktail");
  function editarFicha(f) {
    abrirEditor({ titulo: "Editar ficha", campos: camposFicha(f.tipo), dados: f,
      guardar: async (d) => {
        await gravarFicha(f, porTipo(d, f));
        if (outraPagina(d.tipo, f.tipo)) location.href = paginaFicha({ id: f.id, tipo: d.tipo });
      },
      apagar: async () => { await S.db.collection("fichas").doc(f.id).delete(); S.sel = null; render(); } });
  }
  function novaFicha(tipo, dados) {
    abrirEditor({ titulo: tipo === "cocktail" ? "Novo cocktail" : "Nova ficha", campos: camposFicha(tipo), dados: { tipo, doses: 1, ...dados },
      guardar: async (d) => {
        let id = slugId(d.nome); while (S.fichas.some((x) => x.id === id)) id += "-2";
        await S.db.collection("fichas").doc(id).set({ ...porTipo(d), ingredientes: [], preparacao: "" });
        if (outraPagina(d.tipo, tipo)) { location.href = paginaFicha({ id, tipo: d.tipo }); return; }
        S.sel = id;
      } });
  }
  function editarPrep(f) {
    abrirEditor({ titulo: f.tipo === "cocktail" ? "Método" : "Preparação", campos: [{ k: "preparacao", label: "Passos (um por linha)", tipo: "textarea", rows: 16, obrigatorio: false }], dados: f, guardar: (d) => gravarFicha(f, d) });
  }
  // one line: an order article (or a house preparation) with quantity, unit and aproveitamento; a new name creates an order article
  const CATS_LINHA = () => [...new Set([...S.prod.values()].map((p) => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
  const unDe = (a) => { const b = baseDe(unidadePreco(a)); if (b && b[0] !== "un") return b[0] === "kg" ? "Kg" : "L"; const c = conteudoDe(a); return c ? (c.base === "kg" ? "Kg" : c.base === "l" ? "L" : "un") : "un"; };
  function editarLinha(f, idx) {
    const r = idx >= 0 ? f.ingredientes[idx] : { qtd: null };
    const x = idx >= 0 ? item(r) : null, a = x && x.artigo, i = x && !a ? x.ing : null;
    const cat = $("cats-linha") || document.body.appendChild(h("datalist", { id: "cats-linha" }));
    cat.replaceChildren(...CATS_LINHA().map((c) => h("option", { value: c })));
    const lista = $("ing-nomes"); if (lista) lista.replaceChildren(...nomesLinha().map((n) => h("option", { value: n })));
    const campoPreco = a ? { k: "preco", label: "Preço do artigo sem IVA (€ por " + unidadePreco(a) + ")", tipo: "number", dica: "Muda também nas Encomendas e em todas as fichas que o usam." }
      : { k: "preco", label: "Preço sem IVA (€ por unidade da linha)", tipo: "number", dica: i ? "Preparação da casa: muda em todas as fichas que a usam." : "Só para um artigo novo." };
    abrirEditor({ titulo: idx >= 0 ? x.nome : "Juntar à ficha",
      dados: { nome: x ? (x.falta ? "" : x.nome) : "", qtd: r.qtd, un: x ? x.unidade || (a ? unDe(a) : "") : (f.tipo === "cocktail" ? "L" : "Kg"), ap: r.ap ? Math.round(r.ap * 100) : (i && i.aproveitamento ? Math.round(i.aproveitamento * 100) : null),
        medida: r.medida || "", nota: r.nota || "", preco: a ? a.preco ?? null : i ? i.preco ?? null : null, categoria: "" },
      campos: [{ k: "nome", label: "Artigo", lista: "ing-nomes", dica: "Escolha um artigo das encomendas (ou uma preparação da casa). Um nome novo cria o artigo." },
        { k: "qtd", label: "Quantidade na receita", tipo: "number", dica: f.tipo === "cocktail" ? "5 cL = 0,05 L." : "200 g = 0,2 Kg." },
        { k: "un", label: "Unidade", tipo: "select", opcoes: UNIDADES, dica: "Se o artigo se compra noutra unidade, a app converte (garrafa de 70 cL, caixa de 60 ovos…)." },
        { k: "ap", label: "Aproveitamento (%)", tipo: "number", obrigatorio: false, dica: "A parte que se usa do que se compra: bagos da romã, sumo do limão, peixe limpo. Vazio = 100%." },
        { k: "medida", label: "Medida escrita (opcional)", dica: "Mostra isto em vez do número, ex.: q.b., 2 colheres de bar." },
        { k: "nota", label: "Nota (opcional)", dica: "Ex.: fresco, opcional, em cubo." },
        campoPreco,
        { k: "categoria", label: "Secção nas encomendas (só para artigo novo)", lista: "cats-linha", obrigatorio: false }],
      apagar: idx >= 0 ? () => gravarFicha(f, { ingredientes: f.ingredientes.filter((_, j) => j !== idx) }) : null,
      guardar: async (d) => {
        const ap = Number(d.ap) > 0 && Number(d.ap) < 100 ? Math.round(Number(d.ap)) / 100 : null;
        let nova = null;
        const art = [...S.prod.values()].find((p) => normP(p.nome) === normP(d.nome));
        const ing = art ? null : soltosIng().find(([, y]) => norm(y.nome) === norm(d.nome));
        if (art) {
          if (a && art.id === a.id && d.preco !== (a.preco ?? null)) await S.db.collection("produtos").doc(a.id).update({ preco: d.preco });
          nova = { art: art.id, un: d.un, qtd: d.qtd };
        } else if (ing) {
          if (i && ing[1] === i && d.preco !== (i.preco ?? null)) await S.db.collection("ingredientes").doc(ing[0]).update({ preco: d.preco });
          nova = { ing: ing[0], qtd: d.qtd };
        } else {
          let id = slugId(d.nome); while (S.prod.has(id)) id += "-2";
          const u = { Kg: "kg", L: "L", un: "un" }[d.un] || "un";
          await S.db.collection("produtos").doc(id).set({ nome: d.nome, categoria: d.categoria || (f.tipo === "cocktail" ? "Bar" : "Mercearia"), unidade: u, precoUnidade: u, preco: d.preco, fornecedor: "", semanal: false, obs: "Criado na ficha «" + f.nome + "»." });
          nova = { art: id, un: d.un, qtd: d.qtd };
        }
        if (ap) nova.ap = ap;
        if (d.medida) nova.medida = d.medida;
        if (d.nota) nova.nota = d.nota;
        const lin = [...(f.ingredientes || [])];
        if (idx >= 0) lin[idx] = nova; else lin.push(nova);
        await gravarFicha(f, { ingredientes: lin });
      } });
  }

  // price list by group; changing a price here updates every sheet that uses it
  const ligado = (i) => !!(i.artigo && S.prod.get(i.artigo));
  const sugestao = (id) => { const i = S.ing.get(id); return artigosParecidos(i.nome, id, [...S.prod.values()], { n: 1 })[0] || null; };
  function viewIng() {
    const frag = document.createDocumentFragment();
    const uso = new Map();
    for (const f of S.fichas) for (const r of f.ingredientes || []) if (r.ing) uso.set(r.ing, (uso.get(r.ing) || 0) + 1);
    const q = norm(S.qi);
    const busca = h("input", { type: "search", placeholder: "Procurar ingrediente ou fornecedor", value: S.qi || "", "aria-label": "Procurar ingrediente" });
    busca.addEventListener("input", () => { S.qi = busca.value; const p = busca.selectionStart; render(); const b = document.querySelector("input[type=search]"); b.focus(); b.setSelectionRange(p, p); });
    frag.append(h("div", { class: "tools" }, busca, h("button", { class: "btn primary", onclick: () => editarIng(null) }, "+ Preparação"),
      h("button", { class: "btn", onclick: () => downloadCsv("precos-ingredientes.csv", [["Ingrediente", "Grupo", "Unidade", "Preço (€)", "Vem do artigo das encomendas", "Fornecedor", "Fichas"],
        ...[...S.ing].map(([id, i]) => { const x = precoIng(i); return [i.nome, i.grupo, i.unidade, x.preco == null ? "" : String(Math.round(x.preco * 10000) / 10000).replace(".", ","), x.artigo ? x.artigo.nome : "", fornIng(i), uso.get(id) || 0]; })]) }, "Excel")));
    const semPreco = [...S.ing.keys()].filter((id) => precoIng(S.ing.get(id)).preco == null && uso.get(id)).length;
    const soltos = [...S.ing.keys()].filter((id) => !ligado(S.ing.get(id))), comSug = S.prod.size ? soltos.filter((id) => sugestao(id)).length : 0;
    frag.append(h("p", { class: "note", text: "As fichas usam os artigos das Encomendas, com um só preço. Aqui ficam só as preparações da casa (caldos, xaropes, purés) e o que ainda não tem artigo." +
      (semPreco ? " " + semPreco + (semPreco === 1 ? " ingrediente usado está" : " ingredientes usados estão") + " sem preço." : "") }));
    if (comSug) frag.append(h("div", { class: "alerta", style: "display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap" },
      h("span", { text: soltos.length + (soltos.length === 1 ? " ingrediente ainda tem" : " ingredientes ainda têm") + " preço próprio; " + comSug + (comSug === 1 ? " parece-se" : " parecem-se") + " com artigos das encomendas." }),
      h("button", { class: "btn primary", onclick: reverLigacoes }, "Rever e ligar")));
    // the articles are the price list now; this shows only what has no article: house preparations and the rest
    const ids = [...S.ing.keys()].filter((id) => !ligado(S.ing.get(id))).filter((id) => !q || norm([S.ing.get(id).nome, fornIng(S.ing.get(id))].join(" ")).includes(q));
    const grupos = [...new Set(ids.map((id) => S.ing.get(id).grupo || "Outros"))].sort((a, b) => a.localeCompare(b, "pt"));
    for (const g of grupos) {
      const tb = h("tbody");
      ids.filter((id) => (S.ing.get(id).grupo || "Outros") === g).sort((a, b) => S.ing.get(a).nome.localeCompare(S.ing.get(b).nome, "pt")).forEach((id) => {
        const i = S.ing.get(id), x = precoIng(i), fo = fornIng(i);
        tb.append(h("tr", { class: "tap", onclick: () => editarIng(id) }, h("td", {}, i.nome, fo ? h("small", { text: " · " + fo }) : null, x.artigo ? h("span", { class: "tag " + (x.semConversao ? "warn" : "ok"), style: "margin-left:6px", title: x.artigo.nome, text: x.semConversao ? "unidade diferente" : "encomendas" }) : null),
          h("td", { class: "n" }, x.preco == null ? h("span", { class: "falta", text: "sem preço" }) : eur(x.preco)), h("td", { text: "/" + (i.unidade || "?") }), h("td", { class: "n", text: uso.get(id) || "" })));
      });
      frag.append(h("h2", { class: "sec", text: g }), h("div", { class: "card scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, h("th", { text: "Ingrediente" }), h("th", { class: "n", text: "Preço" }), h("th", { text: "Un" }), h("th", { class: "n", text: "Fichas" }))), tb)));
    }
    if (!ids.length) frag.append(h("div", { class: "card empty" }, h("strong", { text: "Nenhum ingrediente encontrado" })));
    return frag;
  }
  // one sheet with every ingredient that has a likely article
  const reverLigacoes = () => abrirRevisaoLigacoes({ db: S.db, col: "ingredientes",
    itens: [...S.ing].filter(([, i]) => !ligado(i)).map(([id, i]) => ({ id, nome: i.nome, un: i.unidade, proprio: i.preco ?? null, sug: sugestao(id) })).filter((x) => x.sug)
      .sort((a, b) => b.sug.s - a.sug.s || a.nome.localeCompare(b.nome, "pt")),
    nota: "Um ingrediente ligado passa a usar o preço do artigo. Os marcados parecem o mesmo produto; confirme antes de ligar. A laranja: o artigo é vendido noutra unidade e o preço não se converte." });
  const escolherArtigo = (o) => abrirEscolhaArtigo({ db: S.db, produtos: [...S.prod.values()], ...o });
  function editarIng(id) {
    const i = id ? S.ing.get(id) : { unidade: "Kg", grupo: "" };
    const usam = id ? S.fichas.filter((f) => (f.ingredientes || []).some((r) => r.ing === id || (i.artigo && r.art === i.artigo))).sort((a, b) => a.nome.localeCompare(b.nome, "pt")) : [];
    const x = id ? precoIng(i) : { artigo: null }, a = x.artigo;
    const reabrir = () => editarIng(id);
    let ed;
    const sug = id && !a ? sugestao(id) : null;
    const ligacao = !id ? null : a
      ? h("div", { class: "alerta", style: "border-color:var(--ok);background:var(--ok-soft);margin:0 0 10px;display:grid;gap:6px" },
          h("span", {}, "Preço do artigo das encomendas ", h("b", { text: a.nome }), (a.fornecedor ? " (" + a.fornecedor + ")" : "") + ": " + (a.preco == null || a.preco === "" ? "sem preço" : eur(a.preco) + " por " + unidadePreco(a)) +
            (x.semConversao ? ". O artigo é vendido noutra unidade e o preço não se converte para " + i.unidade + "; até lá conta o preço próprio." : precoArtigoPor(a, i.unidade) != null && baseDe(unidadePreco(a)) && baseDe(unidadePreco(a))[1] === 1 && normP(unidadePreco(a)) === normP(i.unidade) ? "." : ", ou " + eur(precoArtigoPor(a, i.unidade)) + "/" + i.unidade + " nas fichas.")),
          h("div", { class: "row-actions", style: "justify-content:flex-start" },
            h("button", { type: "button", class: "btn", onclick: () => { ed.fechar(); escolherArtigo({ col: "ingredientes", id, nome: i.nome, un: i.unidade, depois: reabrir }); } }, "Mudar artigo"),
            h("button", { type: "button", class: "btn danger", onclick: async () => { try { await S.db.collection("ingredientes").doc(id).update({ artigo: null }); ed.fechar(); toast("Desligado: volta ao preço próprio"); reabrir(); } catch (e) { toast("Não foi possível guardar."); } } }, "Desligar")))
      : h("div", { class: "row-actions", style: "justify-content:flex-start;margin:0 0 10px" },
          sug ? h("button", { type: "button", class: "btn primary", onclick: async () => { try { await S.db.collection("ingredientes").doc(id).update({ artigo: sug.p.id }); ed.fechar(); toast("Ligado a " + sug.p.nome); reabrir(); } catch (e) { toast("Não foi possível guardar."); } } }, "Usar o preço de «" + sug.p.nome + "»") : null,
          h("button", { type: "button", class: "btn", onclick: () => { ed.fechar(); escolherArtigo({ col: "ingredientes", id, nome: i.nome, un: i.unidade, depois: reabrir }); } }, sug ? "Outro artigo…" : "Ligar a um artigo das encomendas"));
    const topo = usam.length || ligacao ? h("div", {}, ligacao, usam.length ? h("p", { class: "note", style: "margin:0 0 10px" }, "Usado em: ", usam.map((f, n) => [n ? ", " : "", h("a", { href: paginaFicha(f) }, f.nome)])) : null) : null;
    const campos = [{ k: "nome", label: "Nome" },
      a ? { k: "precoArtigo", label: "Preço do artigo sem IVA (€ por " + unidadePreco(a) + ")", tipo: "number", dica: "Muda também nas Encomendas." } : { k: "preco", label: "Preço sem IVA (€)", tipo: "number" },
      { k: "unidade", label: "Por", tipo: "select", opcoes: UNIDADES },
      { k: "grupo", label: "Grupo", lista: "grupos-ing", dica: "Proteínas, Legumes, Bar…" },
      a ? null : { k: "fornecedor", label: "Fornecedor", lista: "forn-nomes" }, { k: "obs", label: "Notas", tipo: "textarea" }].filter(Boolean);
    ed = abrirEditor({ titulo: id ? i.nome : "Novo ingrediente", dados: { ...i, precoArtigo: a ? a.preco : null }, topo, campos,
      apagar: id && !usam.length ? () => S.db.collection("ingredientes").doc(id).delete() : null,
      guardar: async (d) => {
        const { precoArtigo, ...dados } = d;
        let nid = id; if (!nid) { nid = slugId(d.nome); while (S.ing.has(nid)) nid += "-2"; }
        if (a && precoArtigo !== (a.preco ?? null)) await S.db.collection("produtos").doc(a.id).update({ preco: precoArtigo });
        return S.db.collection("ingredientes").doc(nid).set({ ...i, ...dados });
      } });
  }

  return { custo, precoIng, item, nomesLinha, abrir, viewFicha, editarFicha, novaFicha, editarPrep, editarLinha, viewIng, editarIng, escolherArtigo };
}

// One-off (dados.js entry with correr: "fichasParaArtigos"): every sheet line whose ingredient points to an order article
// becomes a line on that article, keeping quantity, unit and aproveitamento. House preparations stay as they are.
async function fichasParaArtigos(db) {
  const [fichas, ing, prod] = await Promise.all([db.carregar("fichas"), db.carregar("ingredientes"), db.carregar("produtos")]);
  for (const [id, f] of fichas) {
    let mudou = false;
    const lin = (f.ingredientes || []).map((r) => {
      const i = r && r.ing ? ing.get(r.ing) : null;
      if (!i || !i.artigo || !prod.has(i.artigo)) return r;
      mudou = true;
      const n = { art: i.artigo, un: i.unidade || "un", qtd: r.qtd ?? null };
      if (Number(i.aproveitamento) > 0 && Number(i.aproveitamento) < 1) n.ap = Number(i.aproveitamento);
      if (r.medida) n.medida = r.medida;
      if (r.nota) n.nota = r.nota;
      return n;
    });
    if (mudou) await db.collection("fichas").doc(id).update({ ingredientes: lin });
  }
}
