// "Conselho de Turma" — apresentação gerada na hora a partir das notas
// guardadas, com a estrutura do PowerPoint que o colégio já usa: capa,
// negativas, médias, quadro-resumo, um slide por aluno e síntese.
//
// Os slides são descritos uma só vez (lista de retângulos/textos/tabelas,
// em pontos, numa folha de 720×405) e desenhados de duas formas: em HTML
// (ecrã e PDF) e em PowerPoint editável. Mudar o desenho é só em `slides()`.
//
//   ConselhoTurma.abrir({ turmas, selecionadas: [turmaId], professor, aoGuardar })

const ConselhoTurma = (() => {
  const PPTX_URL = "https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js";
  const LOGO = new URL("assets/logo.png", location.href).href;
  const C = {
    azul: "222B68", azulClaro: "E8EBF6", laranja: "FAA61A", laranjaEsc: "D98A05", laranjaClaro: "FDF0D8",
    texto: "1B2140", suave: "606A86", cinza: "E1E4EE", linha: "DDE1EE", branco: "FFFFFF",
    verm: "C0392B", vermClaro: "FBE3DF", verde: "1E8E5A", verdeClaro: "DDF2E6",
  };
  const A = AnaliseNotas;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const corDelta = (d) => [C.verm, C.suave, C.verde][A.sinal(d) + 1];
  const fundoDelta = (d) => [C.vermClaro, C.cinza, C.verdeClaro][A.sinal(d) + 1];

  let raiz = null;
  let st = null;

  // --- Dados --------------------------------------------------------------
  const PARTICULAS = /^(da|de|do|das|dos|e)$/i;
  // "Maria da Luz Silva Santos" -> "Maria da Luz Santos"; até 3 palavras fica inteiro.
  function nomeCurto(nome) {
    const p = nome.trim().split(/\s+/);
    if (p.length <= 3) return p.join(" ");
    let fim = 1;
    if (/^(maria|joão|josé|ana)$/i.test(p[0]) && PARTICULAS.test(p[1])) {
      while (fim < p.length - 1 && PARTICULAS.test(p[fim])) fim++;
      fim++;
    }
    const ultimo = p[p.length - 1];
    return [...p.slice(0, fim), ...(fim < p.length ? [ultimo] : [])].join(" ");
  }
  const iniciais = (nome) => {
    const p = nomeCurto(nome).split(" ").filter((x) => !PARTICULAS.test(x));
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
  };

  // Junta tudo o que os slides precisam, para o momento `alvo` face a `base`.
  function preparar() {
    const turmas = st.turmas.filter((t) => st.selecionadas.has(t.id));
    const alunos = st.alunos.filter((a) => st.selecionadas.has(a.turma_id));
    const ids = new Set(alunos.map((a) => a.id));
    const avals = st.avaliacoes.filter((a) => ids.has(a.aluno_id));
    const momentos = A.momentosPresentes(avals, { soFormais: true });
    const alvo = momentos.find((m) => m.id === st.alvo) || momentos[momentos.length - 1] || null;
    const anteriores = alvo ? momentos.filter((m) => m.ordem < alvo.ordem) : [];
    const base = st.base === "" ? null : anteriores.find((m) => m.id === st.base) || anteriores[anteriores.length - 1] || null;
    if (!alvo) return { turmas, momentos, alvo, base, anteriores, linhas: [], disciplinas: [] };

    const nAlvo = A.notasDoMomento(avals, alvo.id);
    const nBase = base ? A.notasDoMomento(avals, base.id) : new Map();
    const nomes = new Map();
    avals.forEach((a) => {
      const chave = A.chaveDisciplina(a.disciplina);
      if (nAlvo.has(`${a.aluno_id}|${chave}`)) nomes.set(chave, A.nomeDisciplina(a.disciplina));
    });
    const disciplinas = A.ordenarDisciplinas([...nomes.values()]).map((nome) => ({ nome, curto: A.abreviar(nome), chave: A.chaveDisciplina(nome) }));

    const linhas = alunos
      .map((aluno) => {
        const notas = disciplinas
          .map((d) => ({ ...d, antes: nBase.get(`${aluno.id}|${d.chave}`), depois: nAlvo.get(`${aluno.id}|${d.chave}`) }))
          .filter((x) => x.depois !== undefined);
        return {
          nome: aluno.nome,
          curto: nomeCurto(aluno.nome),
          turma: turmas.find((t) => t.id === aluno.turma_id),
          notas,
          media: A.media(notas.map((x) => x.depois)),
          negativas: notas.filter((x) => x.depois < 10),
          comp: A.comparar(nBase, nAlvo, (k) => k.startsWith(`${aluno.id}|`)),
        };
      })
      .filter((l) => l.notas.length)
      .sort((a, b) => a.turma.ano - b.turma.ano || a.turma.nome.localeCompare(b.turma.nome, "pt") || a.nome.localeCompare(b.nome, "pt"));
    return { turmas, momentos, alvo, base, anteriores, linhas, disciplinas, semNotas: alunos.length - linhas.length };
  }

  // --- Slides -------------------------------------------------------------
  const ret = (x, y, w, h, cor, extra = {}) => ({ k: "ret", x, y, w, h, cor, ...extra });
  const txt = (x, y, w, h, t, tam, cor, extra = {}) => ({ k: "txt", x, y, w, h, t, tam, cor, ...extra });
  const grupos = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

  function slides(d) {
    const { turmas, alvo, base, linhas, disciplinas } = d;
    const hoje = new Date();
    const inicio = hoje.getMonth() >= 8 ? hoje.getFullYear() : hoje.getFullYear() - 1;
    const anoLetivo = `${inicio}/${inicio + 1}`;
    const anos = [...new Set(turmas.map((t) => t.ano))].sort((a, b) => a - b);
    const quais = turmas.map((t) => (anos.length > 1 ? `${t.ano}.º ${t.nome}` : t.nome)).sort((a, b) => a.localeCompare(b, "pt"));
    const listaTurmas = quais.length > 1 ? `Turmas ${quais.slice(0, -1).join(", ")} e ${quais[quais.length - 1]}` : `Turma ${quais[0]}`;
    const rodapeTurmas = `${anos.length === 1 ? `${anos[0]}.º ` : ""}${quais.join(" / ")}`;
    const descMomento = (m) => (m.tipo === "final" ? `Final do ${m.periodo}.º Período` : `Intercalar do ${m.periodo}.º Período`);
    const alvoTxt = descMomento(alvo);
    const baseTxt = base ? descMomento(base) : "";
    const mediaRot = alvo.tipo === "final" ? "Média final" : "Média intercalar";
    const pagina = (i, n) => (n > 1 ? ` (${i + 1}/${n})` : "");

    const folha = (sobre, titulo, els) => ({
      fundo: C.branco,
      titulo,
      els: [
        { k: "img", x: 640, y: 18, w: 42, h: 50 },
        txt(36, 23, 590, 19, sobre, 11, C.laranjaEsc, { neg: true }),
        txt(36, 42, 596, 38, titulo, titulo.length > 46 ? 19 : 24, C.azul, { neg: true, serif: true }),
        ...els,
        txt(36, 381, 600, 14, `Colégio de S. José · ${rodapeTurmas} · ${alvoTxt} ${anoLetivo}`, 8, C.suave),
      ],
    });
    const out = [];

    // 1. Capa
    out.push({
      fundo: C.azul,
      titulo: "Capa",
      els: [
        ret(43, 54, 216, 295, C.branco),
        { k: "img", x: 62, y: 92, w: 178, h: 218 },
        txt(295, 79, 381, 28, `Ano letivo ${anoLetivo} · Conselho de Turma`, 14, C.laranja, { neg: true }),
        txt(295, 110, 390, 110, anos.map((a) => `${a}.º Ano`).join(" e "), 46, C.branco, { neg: true, serif: true, val: "middle" }),
        txt(295, 226, 381, 28, `${alvoTxt} · ${listaTurmas}`, 15, C.branco),
        txt(295, 262, 374, 57, base ? `Balanço do grupo com base nas classificações: ${alvoTxt}, em comparação com: ${baseTxt}.` : `Balanço do grupo com base nas classificações: ${alvoTxt}.`, 12, "C9CEE6"),
      ],
    });

    // 2. Negativas
    const totalNeg = linhas.reduce((s, l) => s + l.negativas.length, 0);
    const comNeg = linhas.filter((l) => l.negativas.length);
    grupos(linhas, 12).forEach((g, gi, todos) => {
      const els = [];
      g.forEach((l, i) => {
        const x = 36 + (i % 3) * 219.5;
        const y = 92 + Math.floor(i / 3) * 70;
        const ok = !l.negativas.length;
        els.push(ret(x, y, 208, 64, ok ? C.verdeClaro : C.branco, { linha: C.linha, r: 4 }));
        els.push(ret(x + 7, y + 7, 44, 50, ok ? C.branco : C.cinza, { r: 3 }));
        els.push(txt(x + 7, y + 7, 44, 50, iniciais(l.nome), 15, C.azul, { neg: true, al: "center", val: "middle" }));
        els.push(txt(x + 59, y + 4, 146, 18, l.curto, 11, C.azul, { neg: true, val: "middle" }));
        if (ok) els.push(txt(x + 59, y + 28, 136, 18, "Sem negativas", 11, C.verde, { neg: true }));
        // Cabem 4 etiquetas; havendo mais, a última diz quantas faltam.
        const mostra = l.negativas.length > 4 ? l.negativas.slice(0, 3) : l.negativas;
        const rotulos = mostra.map((n) => `${A.formatarNota(n.depois)} ${n.curto}`);
        if (l.negativas.length > 4) rotulos.push(`+${l.negativas.length - 3} outras`);
        rotulos.forEach((t, j) => {
          const bx = x + 59 + (j % 2) * 71;
          const by = y + 24 + Math.floor(j / 2) * 19;
          els.push(ret(bx, by, 67, 16, C.vermClaro, { r: 3 }));
          els.push(txt(bx, by, 67, 16, t, 10, C.verm, { neg: true, al: "center", val: "middle" }));
        });
      });
      const sobre = totalNeg
        ? `Disciplina e classificação · ${plural(totalNeg, "negativa", "negativas")} em ${comNeg.length} de ${plural(linhas.length, "aluno", "alunos")}`
        : `Nenhuma negativa em ${plural(linhas.length, "aluno", "alunos")}`;
      out.push(folha(sobre, `Negativas · ${alvoTxt}${pagina(gi, todos.length)}`, els));
    });

    // 3. Médias por aluno
    const ordenados = [...linhas].sort((a, b) => b.media - a.media);
    const nTop = Math.min(3, Math.floor(linhas.length / 2));
    grupos(linhas, 12).forEach((g, gi, todos) => {
      const els = [];
      const X0 = 56;
      const LARG = 420;
      const Y0 = 336;
      const ALT = 226; // altura do eixo 0–20
      [0, 5, 10, 15, 20].forEach((v) => {
        const y = Y0 - (v / 20) * ALT;
        els.push(ret(X0, y, LARG, v === 10 ? 1.2 : 0.6, v === 10 ? C.suave : C.cinza));
        els.push(txt(34, y - 7, 18, 14, String(v), 9, C.suave, { al: "right", val: "middle" }));
      });
      const passo = LARG / g.length;
      const larg = Math.min(34, passo * 0.62);
      g.forEach((l, i) => {
        const cx = X0 + passo * (i + 0.5);
        const h = (l.media / 20) * ALT;
        els.push(ret(cx - larg / 2, Y0 - h, larg, h, l.media < 10 ? C.verm : C.azul));
        els.push(txt(cx - 20, Y0 - h - 15, 40, 14, A.formatar(l.media), 10, C.texto, { neg: true, al: "center", val: "bottom" }));
        const partes = l.curto.split(" ");
        const nome = partes.length > 1 ? [partes.slice(0, -1).join(" "), partes[partes.length - 1]] : partes;
        els.push(txt(cx - passo / 2, Y0 + 3, passo, 30, nome, g.length > 8 ? 7 : 9, C.texto, { al: "center" }));
      });
      els.push(ret(496, 100, 187, 259, C.azulClaro, { r: 4 }));
      const rotulo = (t) => ({ t, tam: 13, cor: C.azul, neg: true });
      const top = (lista) => lista.map((l) => ({ t: `${l.curto}  ${A.formatar(l.media)}`, tam: 12 }));
      const espaco = { t: " ", tam: 8 };
      els.push(txt(511, 113, 162, 235, [
        ...(nTop ? [rotulo("Melhores"), ...top(ordenados.slice(0, nTop)), espaco, rotulo("Mais baixas"), ...top(ordenados.slice(-nTop).reverse()), espaco] : []),
        rotulo("Média do grupo"),
        { t: A.formatar(A.media(linhas.map((l) => l.media))), tam: 20, cor: C.azul, neg: true },
      ], 12, C.texto, { entre: 1.35 }));
      out.push(folha("Média das disciplinas com nota · escala 0–20", `${mediaRot} por aluno${pagina(gi, todos.length)}`, els));
    });

    // 4. Quadro-resumo
    const cab = ["Aluno", ...(base ? ["Antes*", "Agora*", "Δ"] : ["Média"]), ...disciplinas.map((x) => x.curto)];
    const wNome = 118;
    const nCols = cab.length - 1;
    const wCol = Math.min(58, (648 - wNome) / nCols);
    grupos(linhas, 10).forEach((g, gi, todos) => {
      const rows = [cab.map((t, i) => ({ t, cor: C.branco, fundo: C.azul, neg: true, al: i ? "center" : "left" }))];
      g.forEach((l, i) => {
        const fundo = i % 2 ? "F6F7FB" : C.branco;
        const medias = base
          ? [
              { t: A.formatar(l.comp.antes) },
              { t: A.formatar(l.comp.n ? l.comp.depois : l.media), neg: true },
              { t: A.formatarDelta(l.comp.delta, { deMedias: true }), cor: l.comp.n ? corDelta(l.comp.delta) : C.suave, neg: true },
            ]
          : [{ t: A.formatar(l.media), neg: true }];
        const celulas = disciplinas.map((x) => {
          const n = l.notas.find((y) => y.chave === x.chave);
          if (!n) return { t: "—", cor: C.suave };
          const t = n.antes !== undefined ? `${A.formatarNota(n.antes)}→${A.formatarNota(n.depois)}` : A.formatarNota(n.depois);
          return n.depois < 10 ? { t, cor: C.verm, fundo: C.vermClaro, neg: true } : { t };
        });
        rows.push([{ t: l.curto, neg: true, al: "left" }, ...medias, ...celulas].map((c) => ({ al: "center", cor: C.texto, fundo, ...c })));
      });
      const els = [{ k: "tab", x: 36, y: 90, colunas: [wNome, ...Array(nCols).fill(wCol)], altura: 23, tam: nCols > 13 ? 7.5 : 9, rows }];
      if (base) {
        els.push(txt(36, 350, 640, 26, `* Antes = ${baseTxt}; Agora = ${alvoTxt}. Médias só das disciplinas com nota nas duas (sem comparação, "Agora" é a média de todas). Onde há um só número, não havia nota na primeira.`, 8, C.suave));
      }
      out.push(folha(base ? `${baseTxt} → ${alvoTxt} · classificações 0–20` : "Classificações 0–20", `Quadro-resumo${pagina(gi, todos.length)}`, els));
    });

    // 5. Um por aluno
    linhas.forEach((l) => {
      const els = [];
      els.push(ret(36, 93, 208, 130, C.cinza, { r: 4 }));
      els.push(txt(36, 93, 208, 130, iniciais(l.nome), 48, C.azul, { neg: true, serif: true, al: "center", val: "middle" }));
      const lista = (f) => l.notas.filter(f).map((n) => n.curto).join(", ") || "nenhuma";
      const difere = (n, s) => n.antes !== undefined && A.sinal(n.depois - n.antes) === s;
      els.push(txt(36, 234, 208, 120, [
        l.negativas.length
          ? { t: `Negativas: ${l.negativas.map((n) => `${n.curto} ${A.formatarNota(n.depois)}`).join(", ")}`, cor: C.verm, neg: true }
          : { t: "Sem negativas", cor: C.verde, neg: true },
        ...(l.comp.n ? [{ t: `Subiu: ${lista((n) => difere(n, 1))}` }, { t: `Desceu: ${lista((n) => difere(n, -1))}` }] : []),
      ], 11, C.texto, { entre: 1.4 }));
      els.push(txt(248, 111, 122, 62, A.formatar(l.media), 46, C.azul, { neg: true, serif: true, al: "center", val: "middle" }));
      els.push(txt(248, 176, 122, 36, [mediaRot.toLowerCase(), `(${plural(l.notas.length, "disciplina", "disciplinas")})`], 11, C.suave, { al: "center" }));
      if (l.comp.n) {
        els.push(ret(258, 226, 102, 20, fundoDelta(l.comp.delta), { r: 10 }));
        els.push(txt(258, 226, 102, 20, `${A.formatarDelta(l.comp.delta, { deMedias: true })} vs. ${base.tipo === "intercalar" ? "intercalar" : `${base.periodo}.º P`}`, 10, corDelta(l.comp.delta), { neg: true, al: "center", val: "middle" }));
        els.push(txt(248, 252, 122, 36, ["disciplinas comparáveis:", `${A.formatar(l.comp.antes)} → ${A.formatar(l.comp.depois)}`], 10, C.suave, { al: "center" }));
      } else if (base) {
        els.push(txt(248, 230, 122, 28, "sem avaliação anterior para comparar", 10, C.suave, { al: "center" }));
      }

      els.push(ret(374, 96, 309, 272, C.branco, { linha: C.linha, r: 4 }));
      els.push(txt(388, 102, 244, 20, "Classificações por disciplina", 12, C.azul, { neg: true, val: "middle" }));
      const passo = Math.min(22, 214 / l.notas.length);
      const b = Math.min(7, passo * 0.34);
      const tam = Math.min(9, passo * 0.45);
      l.notas.forEach((n, i) => {
        const y = 128 + i * passo;
        const neg = n.depois < 10;
        const barra = (yy, v, cor) => {
          els.push(ret(486, yy, 97, b, C.cinza));
          if (v) els.push(ret(486, yy, (v / 20) * 97, b, cor));
        };
        els.push(txt(384, y, 99, passo - 2, n.nome, Math.min(9, passo * 0.5), C.texto, { val: "middle" }));
        if (n.antes !== undefined) {
          const dif = n.depois - n.antes;
          barra(y + 1, n.antes, C.azul);
          barra(y + 2 + b, n.depois, neg ? C.verm : C.laranja);
          els.push(txt(587, y - 1, 24, b + 3, A.formatarNota(n.antes), tam, C.suave, { val: "middle" }));
          els.push(txt(587, y + 1 + b, 24, b + 3, A.formatarNota(n.depois), tam, neg ? C.verm : C.texto, { neg: true, val: "middle" }));
          els.push(ret(618, y + 1, 34, passo - 6, fundoDelta(dif), { r: 4 }));
          els.push(txt(618, y + 1, 34, passo - 6, A.formatarDelta(dif), tam, corDelta(dif), { neg: true, al: "center", val: "middle" }));
        } else {
          barra(y + passo / 2 - b / 2 - 1, n.depois, neg ? C.verm : C.laranja);
          els.push(txt(587, y, 24, passo - 2, A.formatarNota(n.depois), tam, neg ? C.verm : C.texto, { neg: true, val: "middle" }));
        }
      });
      if (base) els.push(ret(388, 351, 10, 10, C.azul), txt(403, 347, 120, 17, baseTxt, 8, C.suave, { val: "middle" }));
      els.push(ret(530, 351, 10, 10, C.laranja), txt(545, 347, 130, 17, alvoTxt, 8, C.suave, { val: "middle" }));
      out.push(folha(`${l.turma.ano}.º ${l.turma.nome}`, l.nome, els));
    });

    // 6. Síntese
    const comparaveis = linhas.filter((l) => l.comp.n);
    const contas = [
      [linhas.length, linhas.length === 1 ? "aluno" : "alunos", C.azul],
      [linhas.length - comNeg.length, "sem negativas", C.verde],
      [comNeg.length, "com negativas", C.verm],
      [linhas.filter((l) => l.negativas.length >= 3).length, "com 3 ou mais", C.verm],
    ];
    if (comparaveis.length) {
      contas.push([comparaveis.filter((l) => A.sinal(l.comp.delta) > 0).length, "subiram", C.azul]);
      contas.push([comparaveis.filter((l) => A.sinal(l.comp.delta) < 0).length, "desceram", C.azul]);
    }
    grupos(linhas, 15).forEach((g, gi, todos) => {
      const els = [];
      const w = (647 - 8 * (contas.length - 1)) / contas.length;
      contas.forEach(([n, rot, cor], i) => {
        const x = 36 + i * (w + 8);
        els.push(ret(x, 90, w, 57, i % 2 ? C.laranjaClaro : C.azulClaro, { r: 4 }));
        els.push(txt(x, 93, w, 32, String(n), 22, cor, { neg: true, serif: true, al: "center", val: "middle" }));
        els.push(txt(x, 125, w, 18, rot, 9, C.suave, { al: "center", val: "middle" }));
      });
      g.forEach((l, i) => {
        const x = 36 + (i % 5) * 130;
        const y = 160 + Math.floor(i / 5) * 72;
        els.push(ret(x, y, 40, 46, C.cinza, { r: 3 }));
        els.push(txt(x, y, 40, 46, iniciais(l.nome), 14, C.azul, { neg: true, al: "center", val: "middle" }));
        els.push(txt(x + 47, y, 70, 28, A.formatar(l.media), 18, C.azul, { neg: true, serif: true, val: "middle" }));
        if (l.comp.n) els.push(txt(x + 47, y + 28, 78, 15, A.formatarDelta(l.comp.delta, { deMedias: true }), 10, corDelta(l.comp.delta), { neg: true }));
        els.push(txt(x, y + 48, 126, 15, l.curto, 9, C.texto, { neg: true }));
      });
      out.push(folha(`Ano letivo ${anoLetivo} · ${listaTurmas}`, `Síntese · ${alvoTxt}${pagina(gi, todos.length)}`, els));
    });
    return out;
  }

  // Um texto é uma string, uma lista de strings, ou lista de {t, tam, cor, neg}.
  const paragrafos = (el) =>
    (Array.isArray(el.t) ? el.t : [el.t]).map((p) => ({ tam: el.tam, cor: el.cor, neg: el.neg, ...(typeof p === "string" ? { t: p } : p) }));

  // --- Desenho em HTML (ecrã e PDF) ---------------------------------------
  // Tudo em cqw: o slide escala com a largura que tiver.
  const u = (pt) => `${((pt / 720) * 100).toFixed(3)}cqw`;
  const ESTILO_SLIDE = `
    .ct-slide { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; container-type: inline-size; font-family: Calibri, Carlito, Arial, sans-serif; line-height: 1.2; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .ct-slide > * { position: absolute; box-sizing: border-box; margin: 0; }
    .ct-slide .ct-t { display: flex; flex-direction: column; overflow-wrap: anywhere; }
    .ct-slide img { object-fit: contain; }
    .ct-slide table { border-collapse: collapse; table-layout: fixed; }
    .ct-slide td { box-sizing: border-box; padding: 0 0.4cqw; border: 1px solid #${C.linha}; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }`;

  function htmlElemento(el) {
    const caixa = `left:${u(el.x)};top:${u(el.y)};${el.w ? `width:${u(el.w)};height:${u(el.h)};` : ""}`;
    if (el.k === "ret") {
      return `<div style="${caixa}background:#${el.cor};${el.linha ? `border:1px solid #${el.linha};` : ""}${el.r ? `border-radius:${u(el.r)};` : ""}"></div>`;
    }
    if (el.k === "img") return `<img src="${LOGO}" alt="" style="${caixa}" />`;
    if (el.k === "tab") {
      const largura = el.colunas.reduce((s, w) => s + w, 0);
      const linha = (r) =>
        `<tr>${r.map((c) => `<td style="height:${u(el.altura)};background:#${c.fundo};color:#${c.cor};text-align:${c.al};${c.neg ? "font-weight:700;" : ""}">${esc(c.t)}</td>`).join("")}</tr>`;
      return `<table style="${caixa}width:${u(largura)};font-size:${u(el.tam)}"><colgroup>${el.colunas.map((w) => `<col style="width:${u(w)}" />`).join("")}</colgroup>${el.rows.map(linha).join("")}</table>`;
    }
    const just = { middle: "center", bottom: "flex-end" }[el.val] || "flex-start";
    const estilo = `${caixa}justify-content:${just};text-align:${el.al || "left"};${el.serif ? "font-family:Cambria,Caladea,Georgia,serif;" : ""}${el.entre ? `line-height:${el.entre};` : ""}`;
    return `<div class="ct-t" style="${estilo}">${paragrafos(el).map((p) => `<span style="font-size:${u(p.tam)};color:#${p.cor};${p.neg ? "font-weight:700;" : ""}">${esc(p.t) || "&nbsp;"}</span>`).join("")}</div>`;
  }
  const htmlSlide = (s) => `<div class="ct-slide" style="background:#${s.fundo}">${s.els.map(htmlElemento).join("")}</div>`;

  // --- Exportar -----------------------------------------------------------
  function nomeFicheiro(d) {
    return `Conselho de Turma ${d.turmas.map((t) => `${t.ano}${t.nome}`).join("-")} ${d.alvo.periodo}P ${d.alvo.tipo}`;
  }

  // Numa moldura escondida, e não numa janela nova: não é bloqueada.
  function exportarPdf() {
    const d = preparar();
    document.querySelector("iframe.ct-impressao")?.remove();
    const f = document.createElement("iframe");
    f.className = "ct-impressao";
    f.style.cssText = "position:fixed;right:100%;bottom:100%;width:960px;height:540px;border:0";
    f.onload = () => {
      const tituloPagina = document.title; // o browser usa-o como nome do PDF
      document.title = nomeFicheiro(d);
      f.contentWindow.focus();
      f.contentWindow.print();
      document.title = tituloPagina;
    };
    f.srcdoc = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${esc(nomeFicheiro(d))}</title><style>
      @page { size: 10in 5.625in; margin: 0; } html, body { margin: 0; } ${ESTILO_SLIDE}
      .ct-slide { width: 10in; height: 5.625in; break-after: page; } .ct-slide:last-child { break-after: auto; }
      </style></head><body>${slides(d).map(htmlSlide).join("")}</body></html>`;
    document.body.appendChild(f);
  }

  async function exportarPptx(botao) {
    const rotulo = botao.textContent;
    botao.disabled = true;
    botao.textContent = "A criar…";
    try {
      if (!window.PptxGenJS) {
        await new Promise((ok, falha) => {
          const s = document.createElement("script");
          s.src = PPTX_URL;
          s.onload = ok;
          s.onerror = falha;
          document.head.appendChild(s);
        });
      }
      const d = preparar();
      const pptx = new PptxGenJS();
      pptx.layout = "LAYOUT_16x9";
      const pol = (pt) => pt / 72;
      slides(d).forEach((s) => {
        const sl = pptx.addSlide();
        sl.background = { color: s.fundo };
        s.els.forEach((el) => {
          const caixa = { x: pol(el.x), y: pol(el.y), w: pol(el.w || 0), h: pol(el.h || 0) };
          if (el.k === "ret") {
            sl.addShape(el.r ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
              ...caixa,
              fill: { color: el.cor },
              line: el.linha ? { color: el.linha, width: 0.75 } : { color: el.cor, width: 0 },
              ...(el.r ? { rectRadius: pol(el.r) } : {}),
            });
          } else if (el.k === "img") {
            sl.addImage({ path: LOGO, ...caixa });
          } else if (el.k === "tab") {
            sl.addTable(
              el.rows.map((r) => r.map((c) => ({ text: c.t, options: { color: c.cor, fill: { color: c.fundo }, bold: !!c.neg, align: c.al, valign: "middle" } }))),
              { x: caixa.x, y: caixa.y, colW: el.colunas.map(pol), rowH: pol(el.altura), fontSize: el.tam, fontFace: "Calibri", margin: 0.03, border: { type: "solid", pt: 0.5, color: C.linha } },
            );
          } else {
            const ps = paragrafos(el);
            sl.addText(
              ps.map((p, i) => ({ text: p.t, options: { fontSize: p.tam, color: p.cor, bold: !!p.neg, breakLine: i < ps.length - 1 } })),
              { ...caixa, margin: 0, align: el.al || "left", valign: el.val || "top", fontFace: el.serif ? "Cambria" : "Calibri", ...(el.entre ? { lineSpacingMultiple: el.entre * 0.85 } : {}) },
            );
          }
        });
      });
      await pptx.writeFile({ fileName: `${nomeFicheiro(d)}.pptx` });
    } catch (err) {
      console.error(err);
      alert("Não foi possível criar o PowerPoint. Confirma a ligação à internet e tenta de novo.");
    }
    botao.disabled = false;
    botao.textContent = rotulo;
  }

  // --- Apresentar em ecrã inteiro -----------------------------------------
  function apresentar() {
    const lista = slides(preparar());
    let i = 0;
    const palco = document.createElement("div");
    palco.className = "ct-palco";
    document.body.appendChild(palco);
    const ir = (n) => {
      i = Math.max(0, Math.min(lista.length - 1, n));
      palco.innerHTML = `${htmlSlide(lista[i])}<span class="ct-palco-num">${i + 1} / ${lista.length}</span>`;
    };
    const sair = () => {
      window.removeEventListener("keydown", teclas, true);
      document.removeEventListener("fullscreenchange", mudou);
      palco.remove();
      if (document.fullscreenElement) document.exitFullscreen();
    };
    const mudou = () => !document.fullscreenElement && sair();
    const teclas = (ev) => {
      const passo = { ArrowRight: 1, PageDown: 1, " ": 1, ArrowLeft: -1, PageUp: -1 }[ev.key];
      if (!passo && !["Escape", "Home", "End"].includes(ev.key)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (ev.key === "Escape") sair();
      else ir(ev.key === "Home" ? 0 : ev.key === "End" ? lista.length - 1 : i + passo);
    };
    window.addEventListener("keydown", teclas, true);
    document.addEventListener("fullscreenchange", mudou);
    palco.addEventListener("click", (ev) => ir(i + (ev.clientX < innerWidth / 3 ? -1 : 1)));
    palco.requestFullscreen?.().catch(() => {}); // sem ecrã inteiro funciona na mesma
    ir(0);
  }

  // --- Janela -------------------------------------------------------------
  const aPresentar = () => !!document.querySelector(".ct-palco");
  const fechar = () => raiz.classList.remove("aberto");

  function montar() {
    if (raiz) return;
    const estilo = document.createElement("style");
    estilo.textContent = ESTILO_SLIDE;
    document.head.appendChild(estilo);
    raiz = document.createElement("div");
    raiz.className = "dt-modal-overlay";
    raiz.innerHTML = `
      <div class="dt-modal dt-modal--full" role="dialog" aria-modal="true" aria-labelledby="ctTitulo">
        <div class="dt-aval-header">
          <div><div class="dt-eyebrow">Avaliações</div><h2 id="ctTitulo" style="margin: 2px 0 0">Conselho de Turma</h2></div>
          <div class="dt-aval-header-actions">
            <button type="button" class="btn btn-primary" data-acao="apresentar">Apresentar</button>
            <button type="button" class="btn btn-secondary" data-acao="editar">Editar notas</button>
            <button type="button" class="btn btn-secondary" data-acao="pdf">PDF</button>
            <button type="button" class="btn btn-secondary" data-acao="pptx">PowerPoint</button>
            <button type="button" class="icon-btn" data-acao="fechar" title="Fechar" aria-label="Fechar">✕</button>
          </div>
        </div>
        <div class="ct-controlos"></div>
        <div class="dt-aval-body"></div>
      </div>`;
    document.body.appendChild(raiz);
    raiz.addEventListener("click", (ev) => {
      if (ev.target === raiz) return fechar();
      const alvo = ev.target.closest("[data-acao]");
      if (!alvo) return;
      const { acao, id } = alvo.dataset;
      if (acao === "fechar") fechar();
      else if (acao === "editar") editar();
      else if (acao === "apresentar") apresentar();
      else if (acao === "pdf") exportarPdf();
      else if (acao === "pptx") exportarPptx(alvo);
      else if (acao === "turma") {
        if (!st.selecionadas.delete(id)) st.selecionadas.add(id);
        desenhar();
      }
    });
    raiz.addEventListener("change", (ev) => {
      const { campo } = ev.target.dataset;
      if (campo === "alvo") {
        st.alvo = ev.target.value;
        st.base = null;
      } else if (campo === "base") st.base = ev.target.value;
      if (campo) desenhar();
    });
    window.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || !raiz.classList.contains("aberto") || aPresentar() || document.querySelector(".ed-overlay.aberto")) return;
      ev.stopImmediatePropagation();
      fechar();
    }, true);
  }

  const botoesExportar = (ativos) =>
    ["apresentar", "pdf", "pptx"].forEach((a) => (raiz.querySelector(`[data-acao="${a}"]`).disabled = !ativos));

  function desenhar() {
    const d = preparar();
    const pronto = d.linhas.length > 0;
    const opcoes = (lista, sel) => lista.map((m) => `<option value="${m.id}" ${m === sel ? "selected" : ""}>${m.nome}</option>`).join("");
    const chips = st.turmas
      .map((t) => `<button type="button" data-acao="turma" data-id="${t.id}" aria-pressed="${st.selecionadas.has(t.id)}">${t.ano}.º ${esc(t.nome)}</button>`)
      .join("");
    raiz.querySelector(".ct-controlos").innerHTML = `
      ${st.turmas.length > 1 ? `<div><span class="imp-rotulo">Turmas</span><div class="ct-chips">${chips}</div></div>` : ""}
      ${d.alvo ? `<div><label class="imp-rotulo" for="ctAlvo">Mostrar</label><select id="ctAlvo" class="form-control" data-campo="alvo">${opcoes(d.momentos, d.alvo)}</select></div>
      <div><label class="imp-rotulo" for="ctBase">Comparar com</label><select id="ctBase" class="form-control" data-campo="base"><option value="">Sem comparação</option>${opcoes(d.anteriores, d.base)}</select></div>` : ""}`;
    botoesExportar(pronto);
    const faltam = d.semNotas ? `<p class="nt-nota" style="margin: 0 0 12px">${plural(d.semNotas, "aluno sem notas neste momento não aparece", "alunos sem notas neste momento não aparecem")}.</p>` : "";
    raiz.querySelector(".dt-aval-body").innerHTML = pronto
      ? `${faltam}<div class="ct-lista">${slides(d).map(htmlSlide).join("")}</div>`
      : `<p class="nt-vazio">${st.selecionadas.size ? "Ainda não há notas intercalares nem finais para estas turmas. Importa-as primeiro." : "Escolhe pelo menos uma turma."}</p>`;
  }

  // Corrigir notas sem sair da reunião: ao guardar, os slides refazem-se.
  function editar() {
    EditarNotas.abrir({
      turmas: st.turmas,
      turmaId: st.turmas.find((t) => st.selecionadas.has(t.id))?.id,
      professor: st.professor,
      momento: preparar().alvo?.id,
      aoGuardar: async () => {
        await carregar();
        await st.aoGuardar?.();
      },
    });
  }

  async function carregar() {
    const este = st;
    este.alunos = await AlunosService.getByTurmas(este.turmas.map((t) => t.id));
    este.avaliacoes = await AvaliacoesService.getByAlunos(este.alunos.map((a) => a.id));
    if (st === este) desenhar();
  }

  async function abrir({ turmas, selecionadas, professor, aoGuardar }) {
    montar();
    st = {
      turmas: [...turmas].sort((a, b) => a.ano - b.ano || a.nome.localeCompare(b.nome, "pt")),
      selecionadas: new Set(selecionadas),
      professor,
      aoGuardar,
      alunos: [],
      avaliacoes: [],
      alvo: null,
      base: null,
    };
    raiz.querySelector(".ct-controlos").innerHTML = "";
    raiz.querySelector(".dt-aval-body").innerHTML = '<p class="nt-vazio">A carregar as notas…</p>';
    botoesExportar(false);
    raiz.classList.add("aberto");
    try {
      await carregar();
    } catch (err) {
      console.error(err);
      raiz.querySelector(".dt-aval-body").innerHTML = '<div class="alert alert-error">Não foi possível carregar as notas. Fecha e tenta de novo.</div>';
    }
  }

  return { abrir };
})();
