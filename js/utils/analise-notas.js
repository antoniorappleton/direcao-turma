// Análise de notas por "momento de avaliação" — partilhado por turma.html,
// aluno.html, turmas-leciono.html, importação e Conselho de Turma.
//
// Um momento é um período + o que se está a avaliar: "1.º P · Intercalar",
// "1.º P · Final", "1.º P · Contínua" (testes, trabalhos, ...). Misturar os
// três numa só média (como se fazia) não diz nada: o que interessa é ver o
// caminho da intercalar para a final, e de um período para o seguinte.
//
// Puro: sem Supabase nem DOM.

const AnaliseNotas = {
  // Nomes oficiais, abreviaturas (para quadros) e sinónimos: o horário diz
  // "FQ"/"INT-FIL", o Excel diz "Físico-Química"/"Integração", a base de
  // dados tem "REDES" e o Excel "Redes" — sem isto as notas não se comparam.
  DISCIPLINAS: [
    { nome: "Português", curto: "Port.", sinonimos: ["port"] },
    { nome: "Inglês", curto: "Ing.", sinonimos: ["ing"] },
    { nome: "Matemática", curto: "Mat.", sinonimos: ["mat"] },
    { nome: "Integração", curto: "Integ.", sinonimos: ["int fil", "integ"] },
    { nome: "Físico-Química", curto: "FQ", sinonimos: ["fq"] },
    { nome: "Religião", curto: "Rel.", sinonimos: ["rel"] },
    { nome: "Educação Física", curto: "EF", sinonimos: ["ef", "ed fisica"] },
    { nome: "Educação Tecnológica", curto: "ET", sinonimos: ["et", "ed tecnologica"] },
    { nome: "Programação", curto: "Prog.", sinonimos: ["prog"] },
    { nome: "Redes", curto: "Redes", sinonimos: [] },
  ],

  normalizar(texto) {
    return String(texto ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  },

  disciplinaConhecida(nome) {
    const n = this.normalizar(nome);
    return this.DISCIPLINAS.find((d) => this.normalizar(d.nome) === n || d.sinonimos.includes(n)) || null;
  },
  // Chave estável para comparar disciplinas escritas de formas diferentes.
  chaveDisciplina(nome) {
    return this.normalizar(this.disciplinaConhecida(nome)?.nome ?? nome);
  },
  nomeDisciplina(nome) {
    return this.disciplinaConhecida(nome)?.nome ?? String(nome ?? "").trim();
  },
  abreviar(nome) {
    const conhecida = this.disciplinaConhecida(nome);
    if (conhecida) return conhecida.curto;
    const texto = String(nome ?? "").trim();
    return texto.length > 7 ? `${texto.slice(0, 5)}.` : texto;
  },
  // Pela ordem da pauta; as desconhecidas ficam no fim, por ordem alfabética.
  ordenarDisciplinas(nomes) {
    const posicao = (n) => {
      const i = this.DISCIPLINAS.indexOf(this.disciplinaConhecida(n));
      return i < 0 ? 99 : i;
    };
    return [...nomes].sort((a, b) => posicao(a) - posicao(b) || a.localeCompare(b, "pt"));
  },

  // --- Momentos -----------------------------------------------------------
  momento(periodo, tipo) {
    const t = tipo === "intercalar" || tipo === "final" ? tipo : "continua";
    const nomes = { intercalar: "Intercalar", continua: "Testes e trabalhos", final: "Final" };
    return {
      id: `${periodo}-${t}`,
      periodo: Number(periodo),
      tipo: t,
      formal: t !== "continua",
      ordem: Number(periodo) * 10 + { intercalar: 1, continua: 2, final: 3 }[t],
      nome: `${periodo}.º P · ${nomes[t]}`,
    };
  },
  momentoDe(avaliacao) {
    return this.momento(avaliacao.periodo, avaliacao.tipo);
  },
  momentosPresentes(avaliacoes, { soFormais = false } = {}) {
    const mapa = new Map();
    avaliacoes.forEach((a) => {
      const m = this.momentoDe(a);
      if (this.temNota(a) && (m.formal || !soFormais)) mapa.set(m.id, m);
    });
    return [...mapa.values()].sort((a, b) => a.ordem - b.ordem);
  },
  // --- Contas -------------------------------------------------------------
  temNota(a) {
    return a.escala === "0-20" && typeof a.nota === "number";
  },
  media(valores) {
    return valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : null;
  },
  formatar(n) {
    return Number.isFinite(n) ? n.toFixed(1).replace(".", ",") : "—";
  },
  formatarNota(n) {
    return Number.isFinite(n) ? String(Math.round(n * 10) / 10).replace(".", ",") : "—";
  },
  // Arredonda antes de decidir o sinal, para nunca mostrar "−0,0".
  // Diferenças de médias levam sempre uma casa decimal; de notas, só se preciso.
  formatarDelta(d, { deMedias = false } = {}) {
    if (!Number.isFinite(d)) return "—";
    const r = Math.round(d * 10) / 10;
    const texto = (deMedias ? Math.abs(r).toFixed(1) : String(Math.abs(r))).replace(".", ",");
    return r > 0 ? `+${texto}` : r < 0 ? `−${texto}` : "0";
  },
  sinal(d) {
    return Math.sign(Math.round((d || 0) * 10));
  },

  // Map "aluno|disciplina" -> nota, para um momento. Contínua: média dos
  // vários testes. Intercalar/final: a mais recente, se houver repetidas.
  notasDoMomento(avaliacoes, momentoId) {
    const grupos = new Map();
    avaliacoes.forEach((a) => {
      if (!this.temNota(a) || this.momentoDe(a).id !== momentoId) return;
      const chave = `${a.aluno_id}|${this.chaveDisciplina(a.disciplina)}`;
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push(a);
    });
    const notas = new Map();
    grupos.forEach((lista, chave) => {
      const formal = this.momentoDe(lista[0]).formal;
      const recente = lista.reduce((m, a) => (String(a.data) > String(m.data) ? a : m));
      notas.set(chave, formal ? recente.nota : this.media(lista.map((a) => a.nota)));
    });
    return notas;
  },

  // Compara dois mapas de notasDoMomento usando só o que existe nos dois:
  // uma disciplina nova na final não pode fazer "subir" a média.
  comparar(base, alvo, filtro = () => true) {
    const pares = [...alvo].filter(([k]) => base.has(k) && filtro(k));
    const antes = this.media(pares.map(([k]) => base.get(k)));
    const depois = this.media(pares.map(([, v]) => v));
    return { antes, depois, n: pares.length, delta: pares.length ? depois - antes : null };
  },

  // Tabela "uma linha por disciplina (ou aluno), uma coluna por momento",
  // com a diferença para o momento formal anterior.
  tabelaEvolucao(avaliacoes, { por, rotulo, titulo, editavel = false }) {
    const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const momentos = this.momentosPresentes(avaliacoes);
    if (!momentos.length) return '<p class="nt-vazio">Ainda não há notas para mostrar.</p>';
    const notas = new Map(momentos.map((m) => [m.id, this.notasDoMomento(avaliacoes, m.id)]));
    const parte = por === "aluno" ? 0 : 1;
    const nomes = new Map();
    avaliacoes.filter((a) => this.temNota(a)).forEach((a) => {
      if (por === "aluno") nomes.set(a.aluno_id, rotulo(a.aluno_id));
      else nomes.set(this.chaveDisciplina(a.disciplina), this.nomeDisciplina(a.disciplina));
    });
    let chaves = [...nomes.keys()];
    if (por === "aluno") chaves.sort((a, b) => nomes.get(a).localeCompare(nomes.get(b), "pt"));
    else {
      const ordem = this.ordenarDisciplinas([...nomes.values()]);
      chaves.sort((a, b) => ordem.indexOf(nomes.get(a)) - ordem.indexOf(nomes.get(b)));
    }

    // Com `editavel`, cada valor é um botão que abre o editor nesse sítio.
    const valorHtml = (m, chave, html) =>
      editavel && chave ? `<button type="button" class="nt-ed" data-ed-momento="${m.id}" data-ed-chave="${esc(chave)}" title="Editar">${html}</button>` : html;
    const celula = (m, i, filtro, chave) => {
      const valor = this.media([...notas.get(m.id)].filter(([k]) => filtro(k)).map(([, v]) => v));
      if (valor === null) return `<td class="nt-num nt-vazia">${valorHtml(m, chave, "—")}</td>`;
      const anterior = m.formal ? momentos.slice(0, i).filter((x) => x.formal).pop() : null;
      const c = anterior ? this.comparar(notas.get(anterior.id), notas.get(m.id), filtro) : null;
      const delta = c?.n
        ? ` <span class="nt-delta nt-delta--${["desce", "igual", "sobe"][this.sinal(c.delta) + 1]}" title="Face a ${anterior.nome}: ${this.formatar(c.antes)} → ${this.formatar(c.depois)} (só o que tem nota nos dois)">${this.formatarDelta(c.delta, { deMedias: true })}</span>`
        : "";
      return `<td class="nt-num">${valorHtml(m, chave, `<span class="${valor < 10 ? "nt-neg" : ""}">${this.formatar(valor)}</span>`)}${delta}</td>`;
    };
    const linha = (nome, filtro, classe = "", chave = "") =>
      `<tr class="${classe}"><td>${esc(nome)}</td>${momentos.map((m, i) => celula(m, i, filtro, chave)).join("")}</tr>`;

    return `<div class="nt-scroll"><table class="dt-aval-grid nt-evolucao">
      <thead><tr><th>${esc(titulo)}</th>${momentos.map((m) => `<th class="nt-num">${m.nome}</th>`).join("")}</tr></thead>
      <tbody>${chaves.map((c) => linha(nomes.get(c), (k) => k.split("|")[parte] === c, "", c)).join("")}
      ${chaves.length > 1 ? linha("Média geral", () => true, "nt-total") : ""}</tbody></table></div>
      <p class="nt-nota">A diferença compara com a avaliação anterior (intercalar ou final), só onde há nota nas duas.${editavel ? " Clica num valor para o editar." : ""}</p>`;
  },
};
