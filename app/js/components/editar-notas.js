// Editar notas — o mesmo editor em todos os ecrãs (turma, aluno, turmas que
// leciono, Conselho de Turma).
//
//   EditarNotas.abrir({ turmas, turmaId, professor, momento, alunoId, disciplina, aoGuardar })
//     A pauta de um momento (alunos × disciplinas) com todas as notas editáveis.
//     `alunoId`/`disciplina` mostram só essa linha/coluna; `momento`: "1-final".
//   EditarNotas.uma({ avaliacao, nome, aoGuardar })
//     Uma avaliação com tudo: nota, domínios, comentário, data, tipo...

const EditarNotas = (() => {
  const A = AnaliseNotas;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const mostrar = (v) => (v === null || v === undefined ? "" : String(Number(v)).replace(".", ","));
  const TIPOS = {
    teste: "Teste", questao_aula: "Questão Aula", trabalho: "Trabalho", apresentacao: "Apresentação", oralidade: "Oralidade",
    projeto: "Projeto", ficha: "Ficha", intercalar: "Avaliação Intercalar", final: "Avaliação Final de Período", outro: "Outro",
  };
  const DOMINIOS = [["saber_ser", "Saber Ser"], ["saber_fazer", "Saber Fazer"], ["saber_saber", "Saber Saber"]];
  const temValor = (v) => v !== null && v !== undefined;

  // "" -> null; "14,5" -> 14.5; o que não for uma nota válida -> NaN.
  function lerNota(texto, maximo = 20) {
    const t = String(texto).trim().replace(",", ".");
    if (!t) return null;
    const n = /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN;
    return n <= maximo ? n : NaN;
  }
  const maximoDe = (a) => (!a || a.escala === "0-20" ? 20 : 999.99);

  let grelha = null; // janela da pauta
  let ficha = null; // janela de uma avaliação
  let st = null;
  let fi = null;

  const aberta = (el) => !!el?.classList.contains("aberto");
  // Vai para o fim da página ao abrir, para ficar por cima das outras janelas.
  function mostrarJanela(el) {
    document.body.appendChild(el);
    el.classList.add("aberto");
  }

  window.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !(aberta(ficha) || aberta(grelha))) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    if (aberta(ficha)) fecharFicha();
    else fecharGrelha();
  }, true);
  window.addEventListener("beforeunload", (ev) => {
    if (aberta(grelha) && st.pend.size) ev.preventDefault();
  });

  // --- Pauta --------------------------------------------------------------
  function montarGrelha() {
    if (grelha) return;
    grelha = document.createElement("div");
    grelha.className = "dt-modal-overlay ed-overlay";
    grelha.innerHTML = `
      <div class="dt-modal dt-modal--full" role="dialog" aria-modal="true" aria-labelledby="edTitulo">
        <div class="dt-aval-header">
          <div><div class="dt-eyebrow">Avaliações</div><h2 id="edTitulo" style="margin: 2px 0 0">Editar notas</h2></div>
          <button type="button" class="icon-btn" data-acao="fechar" title="Fechar" aria-label="Fechar">✕</button>
        </div>
        <div class="ct-controlos"></div>
        <div class="dt-aval-body"></div>
        <div class="imp-rodape"></div>
      </div>`;
    grelha.addEventListener("click", aoClicar);
    grelha.addEventListener("change", (ev) => {
      if (ev.target.dataset.campo !== "turma") return;
      if (st.aGravar || !podeSair()) {
        ev.target.value = st.turmaId;
        return;
      }
      st.turmaId = ev.target.value;
      st.alunoId = null;
      st.aviso = "";
      carregar();
    });
    grelha.addEventListener("input", (ev) => {
      const input = ev.target.closest("input[data-chave]");
      if (!input) return;
      anotar(input);
      desenharRodape();
    });
    // Enter e setas: andar pela coluna, como no Excel.
    grelha.addEventListener("keydown", (ev) => {
      const input = ev.target.closest("input[data-chave]");
      const passo = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (!input || !passo) return;
      ev.preventDefault();
      const coluna = [...grelha.querySelectorAll("input[data-chave]")].filter((i) => i.dataset.col === input.dataset.col);
      const alvo = coluna[coluna.indexOf(input) + passo];
      alvo?.focus();
      alvo?.select();
    });
  }

  const momentoId = () => A.momento(st.periodo, st.tipo).id;
  function podeSair() {
    if (st.pend.size && !confirm("Tens notas por guardar. Queres sair sem as guardar?")) return false;
    st.pend.clear();
    return true;
  }
  function fecharGrelha() {
    if (!st.aGravar && podeSair()) grelha.classList.remove("aberto");
  }

  async function abrir({ turmas, turmaId, professor, momento, alunoId = null, disciplina = null, aoGuardar }) {
    montarGrelha();
    const [p, t] = String(momento || "").split("-");
    const mes = new Date().getMonth() + 1;
    st = {
      turmas: [...turmas].sort((a, b) => a.ano - b.ano || a.nome.localeCompare(b.nome, "pt")),
      turmaId: turmaId || turmas[0]?.id,
      professor, aoGuardar, alunoId, disciplina,
      periodo: Number(p) || (mes >= 9 ? 1 : mes <= 3 ? 2 : 3),
      tipo: t || "final",
      alunos: [], avals: [], colunas: [], pend: new Map(), pedido: 0, aCarregar: false, aGravar: false, erro: "", aviso: "",
    };
    mostrarJanela(grelha);
    await carregar();
  }

  async function carregar() {
    const este = st;
    const pedido = ++este.pedido;
    const atual = () => st === este && este.pedido === pedido;
    este.aCarregar = true;
    este.erro = "";
    if (!este.alunos.length || este.alunos[0].turma_id !== este.turmaId) {
      grelha.querySelector(".dt-aval-body").innerHTML = '<p class="nt-vazio">A carregar as notas…</p>';
    }
    desenharRodape();
    try {
      const alunos = await AlunosService.getByTurmas([este.turmaId]);
      const [avals, catalogo] = await Promise.all([
        AvaliacoesService.getByAlunos(alunos.map((a) => a.id)),
        AvaliacoesService.getDisciplinasDaTurma(este.turmaId),
      ]);
      if (!atual()) return;
      este.alunos = alunos.sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
      este.avals = avals;
      // Uma coluna por disciplina; grava-se com o nome que a turma já usa.
      const nomes = new Map();
      [...avals.map((a) => a.disciplina), ...catalogo].forEach((d) => {
        if (!nomes.has(A.chaveDisciplina(d))) nomes.set(A.chaveDisciplina(d), d);
      });
      const ordem = A.ordenarDisciplinas([...nomes.values()]);
      este.colunas = [...nomes]
        .map(([chave, gravar]) => ({ chave, gravar, nome: A.nomeDisciplina(gravar) }))
        .sort((a, b) => ordem.indexOf(a.gravar) - ordem.indexOf(b.gravar));
      limparPendentes();
    } catch (err) {
      console.error(err);
      if (!atual()) return;
      este.erro = "Não foi possível carregar as notas. Fecha e tenta de novo.";
    }
    este.aCarregar = false;
    desenhar();
  }

  // A avaliação por trás de uma célula: a mesma que conta para as médias.
  function registoDe(alunoId, chave) {
    const lista = st.avals.filter((a) => a.aluno_id === alunoId && A.momentoDe(a).id === momentoId() && A.chaveDisciplina(a.disciplina) === chave);
    const comNota = lista.filter((a) => A.temNota(a));
    const uteis = comNota.length ? comNota : lista;
    return { a: uteis.length ? uteis.reduce((m, x) => (String(x.data) > String(m.data) ? x : m)) : null, n: lista.length };
  }
  const igual = (x, y) => (x ?? null) === (y ?? null);

  function anotar(input) {
    const { chave } = input.dataset;
    const { a } = registoDe(...chave.split("|"));
    const v = lerNota(input.value, maximoDe(a));
    if (igual(v, a?.nota)) st.pend.delete(chave);
    else st.pend.set(chave, input.value);
    st.aviso = "";
    input.className = classeInput(chave, input.value, a);
    input.setAttribute("aria-invalid", Number.isNaN(v));
  }
  function classeInput(chave, texto, a) {
    const v = lerNota(texto, maximoDe(a));
    if (Number.isNaN(v)) return "ed-nota ed-erro";
    return `ed-nota${st.pend.has(chave) ? " ed-mudou" : ""}${v !== null && v < 10 && maximoDe(a) === 20 ? " nt-neg" : ""}`;
  }
  // Depois de recarregar, só fica pendente o que ainda difere do gravado.
  function limparPendentes() {
    [...st.pend].forEach(([k, texto]) => {
      const { a } = registoDe(...k.split("|"));
      if (igual(lerNota(texto, maximoDe(a)), a?.nota)) st.pend.delete(k);
    });
  }

  function desenharControlos() {
    const seg = (campo, opcoes) =>
      `<div class="imp-seg" role="group">${opcoes.map(([v, t]) => `<button type="button" data-acao="${campo}" data-valor="${v}" aria-pressed="${String(st[campo]) === String(v)}">${t}</button>`).join("")}</div>`;
    const tipos = [["intercalar", "Intercalar"], ["final", "Final"], ["continua", "Testes e trabalhos"]].filter(([v]) => st.periodo !== 3 || v !== "intercalar");
    const foco = [st.alunos.find((a) => a.id === st.alunoId)?.nome, st.colunas.find((c) => c.chave === st.disciplina)?.nome].filter(Boolean);
    const opTurmas = st.turmas.map((t) => `<option value="${t.id}" ${t.id === st.turmaId ? "selected" : ""}>${t.ano}.º ${esc(t.nome)}</option>`).join("");
    grelha.querySelector(".ct-controlos").innerHTML = `
      ${st.turmas.length > 1 ? `<div><label class="imp-rotulo" for="edTurma">Turma</label><select id="edTurma" class="form-control" data-campo="turma">${opTurmas}</select></div>` : ""}
      <div><span class="imp-rotulo">Período</span>${seg("periodo", [[1, "1.º"], [2, "2.º"], [3, "3.º"]])}</div>
      <div><span class="imp-rotulo">Notas</span>${seg("tipo", tipos)}</div>
      ${foco.length ? `<div class="ct-chips"><button type="button" data-acao="tudo" aria-pressed="true" title="Mostrar a turma toda">${foco.map(esc).join(" · ")} ✕</button></div>` : ""}`;
  }

  function desenhar() {
    desenharControlos();
    const corpo = grelha.querySelector(".dt-aval-body");
    const { scrollTop } = corpo;
    const lado = corpo.querySelector(".nt-scroll")?.scrollLeft || 0;
    const erro = st.erro ? `<div class="alert alert-error" role="alert">${esc(st.erro)}</div>` : "";
    corpo.innerHTML = erro + (st.tipo === "continua" ? htmlTestes() : htmlPauta());
    corpo.scrollTop = scrollTop;
    const nova = corpo.querySelector(".nt-scroll");
    if (nova) nova.scrollLeft = lado;
    desenharRodape();
  }

  const alunosVisiveis = () => st.alunos.filter((a) => !st.alunoId || a.id === st.alunoId);

  function htmlPauta() {
    const colunas = st.colunas.filter((c) => !st.disciplina || c.chave === st.disciplina);
    if (!st.alunos.length) return st.erro ? "" : '<p class="nt-vazio">Esta turma ainda não tem alunos.</p>';
    if (!colunas.length) return '<p class="nt-vazio">Esta turma ainda não tem disciplinas. Importa as notas ou regista a primeira avaliação.</p>';
    const celula = (al, c) => {
      const chave = `${al.id}|${c.chave}`;
      const { a, n } = registoDe(al.id, c.chave);
      const texto = st.pend.get(chave) ?? mostrar(a?.nota);
      const extra = a && (a.observacao || DOMINIOS.some(([k]) => temValor(a[k])));
      const dica = n > 1 ? `Há ${n} notas repetidas: abre para apagar a que está a mais` : extra ? "Domínios e comentário" : "Mais campos";
      return `<td class="nt-num"><div class="ed-celula">
        <input type="text" inputmode="decimal" autocomplete="off" class="${classeInput(chave, texto, a)}" data-chave="${esc(chave)}" data-col="${esc(c.chave)}" value="${esc(texto)}" aria-label="${esc(al.nome)}, ${esc(c.nome)}" />
        <button type="button" class="ed-mais" data-acao="detalhe" data-id="${esc(chave)}" title="${dica}" aria-label="Detalhes: ${esc(al.nome)}, ${esc(c.nome)}">${n > 1 ? `×${n}` : extra ? "●" : "⋯"}</button>
      </div></td>`;
    };
    return `<p class="nt-nota" style="margin: 0 0 10px">Clica numa nota e escreve. Enter ou as setas passam ao aluno seguinte. O botão ao lado da nota abre os domínios e o comentário.</p>
      <div class="nt-scroll"><table class="imp-pauta ed-pauta">
      <thead><tr><th>Aluno</th>${colunas.map((c) => `<th class="nt-num" title="${esc(c.nome)}">${esc(A.abreviar(c.nome))}</th>`).join("")}</tr></thead>
      <tbody>${alunosVisiveis().map((al) => `<tr><td>${esc(al.nome)}</td>${colunas.map((c) => celula(al, c)).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  // Testes e trabalhos: podem ser vários por disciplina, por isso é uma lista.
  function htmlTestes() {
    const nomes = new Map(alunosVisiveis().map((a) => [a.id, a.nome]));
    const lista = st.avals
      .filter((a) => nomes.has(a.aluno_id) && A.momentoDe(a).id === momentoId() && (!st.disciplina || A.chaveDisciplina(a.disciplina) === st.disciplina))
      .sort((a, b) => nomes.get(a.aluno_id).localeCompare(nomes.get(b.aluno_id), "pt") || String(b.data).localeCompare(String(a.data)));
    if (!lista.length) return '<p class="nt-vazio">Não há testes nem trabalhos registados neste período.</p>';
    const linha = (a) => `<div class="admin-list-item"><div><strong>${esc(nomes.get(a.aluno_id))}</strong>
        <span style="color: var(--text-muted); font-size: 12px; display: block">${[a.disciplina, a.titulo, TIPOS[a.tipo] || a.tipo, formatDate(a.data)].map(esc).join(" · ")}</span></div>
        <div style="display: flex; align-items: center; gap: 8px"><strong>${mostrar(a.nota) || "—"}</strong><button type="button" class="btn btn-secondary" data-acao="teste" data-id="${a.id}">Editar</button></div></div>`;
    return `<div class="admin-list-container" style="max-height: none">${lista.map(linha).join("")}</div>`;
  }

  function desenharRodape() {
    const rodape = grelha.querySelector(".imp-rodape");
    if (st.tipo === "continua") {
      rodape.innerHTML = "";
      return;
    }
    const invalidas = [...st.pend].filter(([k, t]) => Number.isNaN(lerNota(t, maximoDe(registoDe(...k.split("|")).a)))).length;
    const texto = invalidas
      ? `<span class="nt-neg">${plural(invalidas, "nota inválida", "notas inválidas")}: escreve um número de 0 a 20</span>`
      : `<span role="status">${st.pend.size ? plural(st.pend.size, "nota alterada", "notas alteradas") : st.aviso || "Sem alterações"}</span>`;
    const ocupado = st.aCarregar || st.aGravar;
    rodape.innerHTML = `${texto}<button type="button" class="btn btn-secondary" data-acao="anular" ${st.pend.size && !ocupado ? "" : "disabled"}>Anular</button>
      <button type="button" class="btn btn-primary" data-acao="guardar" ${st.pend.size && !invalidas && !ocupado ? "" : "disabled"}>${st.aGravar ? "A guardar…" : `Guardar em ${A.momento(st.periodo, st.tipo).nome}`}</button>`;
  }

  function aoClicar(ev) {
    if (ev.target === grelha) return fecharGrelha();
    const alvo = ev.target.closest("[data-acao]");
    if (!alvo) return;
    const { acao, valor, id } = alvo.dataset;
    if (acao === "fechar") return fecharGrelha();
    if (st.aCarregar || st.aGravar) return;
    if (acao === "periodo" || acao === "tipo") {
      if (String(st[acao]) === valor || !podeSair()) return;
      st.aviso = "";
      st[acao] = acao === "periodo" ? Number(valor) : valor;
      if (st.periodo === 3 && st.tipo === "intercalar") st.tipo = "final";
      desenhar();
    } else if (acao === "tudo") {
      st.alunoId = null;
      st.disciplina = null;
      desenhar();
    } else if (acao === "anular") {
      st.pend.clear();
      desenhar();
    } else if (acao === "guardar") guardar();
    else if (acao === "detalhe") abrirDetalhe(id);
    else if (acao === "teste") {
      const a = st.avals.find((x) => x.id === id);
      uma({ avaliacao: a, nome: st.alunos.find((x) => x.id === a.aluno_id)?.nome, aoGuardar: depoisDeGravar });
    }
  }

  function novaLinha(alunoId, chave, nota) {
    return {
      aluno_id: alunoId,
      turma_id: st.alunos.find((a) => a.id === alunoId).turma_id,
      disciplina: st.colunas.find((c) => c.chave === chave).gravar,
      periodo: st.periodo,
      tipo: st.tipo,
      titulo: st.tipo === "final" ? `Avaliação Final do ${st.periodo}.º Período` : "Avaliação Intercalar",
      data: todayIso(),
      nota,
      escala: "0-20",
      criado_por: st.professor?.id || null,
    };
  }

  function abrirDetalhe(chave) {
    const [alunoId, disc] = chave.split("|");
    const { a } = registoDe(alunoId, disc);
    const pendente = st.pend.has(chave) ? lerNota(st.pend.get(chave), maximoDe(a)) : undefined;
    const base = a || novaLinha(alunoId, disc, null);
    uma({
      avaliacao: pendente === undefined || Number.isNaN(pendente) ? base : { ...base, nota: pendente },
      nome: st.alunos.find((x) => x.id === alunoId).nome,
      aoGuardar: () => {
        st.pend.delete(chave);
        return depoisDeGravar();
      },
    });
  }

  async function depoisDeGravar() {
    const este = st;
    este.aviso = "Alteração guardada";
    await carregar();
    await este.aoGuardar?.();
  }

  async function guardar() {
    const este = st;
    const novas = [];
    const mudam = [];
    const apagam = [];
    este.pend.forEach((texto, chave) => {
      const [alunoId, disc] = chave.split("|");
      const { a } = registoDe(alunoId, disc);
      const nota = lerNota(texto, maximoDe(a));
      if (!a) novas.push(novaLinha(alunoId, disc, nota));
      // Nota apagada: a avaliação só desaparece se não tiver mais nada.
      else if (nota === null && !a.observacao && !DOMINIOS.some(([k]) => temValor(a[k]))) apagam.push(a.id);
      else mudam.push([a.id, { nota }]);
    });
    const semNota = apagam.length + mudam.filter(([, m]) => m.nota === null).length;
    if (semNota && !confirm(`Vais apagar ${plural(semNota, "nota", "notas")}. Continuar?`)) return;

    const total = este.pend.size;
    este.aGravar = true;
    grelha.querySelectorAll("input[data-chave]").forEach((i) => (i.disabled = true));
    desenharRodape();
    let falhou = null;
    try {
      if (novas.length) await AvaliacoesService.createMany(novas);
      const res = await Promise.allSettled([
        ...mudam.map(([id, m]) => AvaliacoesService.update(id, m)),
        ...apagam.map((id) => AvaliacoesService.delete(id)),
      ]);
      falhou = res.find((r) => r.status === "rejected")?.reason || null;
    } catch (err) {
      falhou = err;
    }
    await carregar(); // o que já ficou gravado deixa de estar pendente
    este.aGravar = false;
    if (falhou) {
      console.error(falhou);
      este.erro = `Nem tudo ficou guardado (${falhou.message || "erro de ligação"}). As notas a amarelo ainda não estão gravadas.`;
    } else if (!este.erro) este.aviso = plural(total, "nota guardada", "notas guardadas");
    desenhar();
    Promise.resolve(este.aoGuardar?.()).catch(console.error);
  }

  // --- Uma avaliação ------------------------------------------------------
  function montarFicha() {
    if (ficha) return;
    ficha = document.createElement("div");
    ficha.className = "dt-modal-overlay ed-overlay";
    ficha.innerHTML = '<div class="dt-modal" role="dialog" aria-modal="true" aria-labelledby="edFichaTitulo"><form novalidate></form></div>';
    const form = ficha.querySelector("form");
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      gravarFicha();
    });
    form.addEventListener("click", (ev) => {
      const acao = ev.target.closest("[data-acao]")?.dataset.acao;
      if (acao === "cancelar") fecharFicha();
      else if (acao === "apagar") apagarFicha();
    });
    form.addEventListener("change", (ev) => {
      if (["tipo", "periodo"].includes(ev.target.name)) ajustarFicha();
    });
  }
  function fecharFicha() {
    if (!fi.ocupado) ficha.classList.remove("aberto");
  }

  function ajustarFicha() {
    const f = ficha.querySelector("form").elements;
    const opcao = f.tipo.querySelector('[value="intercalar"]');
    opcao.disabled = f.periodo.value === "3";
    if (opcao.disabled && f.tipo.value === "intercalar") f.tipo.value = "final";
    ficha.querySelector(".ed-dominios").hidden = !["intercalar", "final"].includes(f.tipo.value);
  }

  function uma({ avaliacao: a, nome, aoGuardar }) {
    montarFicha();
    fi = { a, aoGuardar, ocupado: false };
    const num = (campo, rotulo, v) =>
      `<div class="form-group"><label for="ed_${campo}">${rotulo}</label><input type="text" inputmode="decimal" autocomplete="off" id="ed_${campo}" name="${campo}" class="form-control" value="${mostrar(v)}" /></div>`;
    const opcoes = (pares, sel) => pares.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(t)}</option>`).join("");
    const tipos = Object.entries({ ...TIPOS, ...(TIPOS[a.tipo] ? {} : { [a.tipo]: a.tipo }) });
    ficha.querySelector("form").innerHTML = `
      <h3 class="app-card-title" id="edFichaTitulo" style="margin-bottom: 16px">${esc(nome)} · ${esc(a.disciplina)}</h3>
      ${num("nota", `Nota${a.escala && a.escala !== "0-20" ? "" : " (0 a 20)"}`, a.nota)}
      <div class="ed-dominios"><div class="form-row">${DOMINIOS.map(([k, r]) => num(k, r, a[k])).join("")}</div></div>
      <div class="form-group"><label for="ed_observacao">Comentário</label><textarea id="ed_observacao" name="observacao" class="form-control" rows="4">${esc(a.observacao)}</textarea></div>
      <details class="ed-outros"><summary>Disciplina, período, tipo e data</summary>
        <div class="form-row">
          <div class="form-group"><label for="ed_disciplina">Disciplina</label><input id="ed_disciplina" name="disciplina" class="form-control" list="edDisciplinas" value="${esc(a.disciplina)}" /><datalist id="edDisciplinas">${A.DISCIPLINAS.map((d) => `<option value="${d.nome}"></option>`).join("")}</datalist></div>
          <div class="form-group"><label for="ed_periodo">Período</label><select id="ed_periodo" name="periodo" class="form-control">${opcoes([1, 2, 3].map((p) => [p, `${p}.º Período`]), a.periodo)}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label for="ed_tipo">Tipo</label><select id="ed_tipo" name="tipo" class="form-control">${opcoes(tipos, a.tipo)}</select></div>
          <div class="form-group"><label for="ed_data">Data</label><input type="date" id="ed_data" name="data" class="form-control" value="${esc(String(a.data || "").slice(0, 10))}" /></div>
        </div>
        <div class="form-group"><label for="ed_titulo">Designação</label><input id="ed_titulo" name="titulo" class="form-control" value="${esc(a.titulo)}" /></div>
        <div class="form-row">
          <div class="form-group"><label for="ed_escala">Escala</label><input id="ed_escala" name="escala" class="form-control" value="${esc(a.escala || "0-20")}" /></div>
          ${num("peso", "Peso % (opcional)", a.peso)}
        </div>
      </details>
      <div class="ed-msg" role="alert"></div>
      <div class="ed-botoes"><button type="submit" class="btn btn-primary">Guardar</button>
        <button type="button" class="btn btn-secondary" data-acao="cancelar">Cancelar</button>
        ${a.id ? '<button type="button" class="btn btn-secondary ed-apagar" data-acao="apagar">Apagar</button>' : ""}</div>`;
    ajustarFicha();
    mostrarJanela(ficha);
    const nota = ficha.querySelector('[name="nota"]');
    nota.focus();
    nota.select();
  }

  function erroFicha(texto) {
    ficha.querySelector(".ed-msg").innerHTML = texto ? `<div class="alert alert-error">${esc(texto)}</div>` : "";
    if (texto) ficha.querySelector(".ed-botoes").scrollIntoView({ block: "end" });
  }
  function ocuparFicha(sim) {
    fi.ocupado = sim;
    ficha.querySelectorAll(".ed-botoes button").forEach((b) => (b.disabled = sim));
  }

  async function gravarFicha() {
    if (fi.ocupado) return;
    const f = ficha.querySelector("form").elements;
    const v = (k) => f[k].value.trim();
    const formal = ["intercalar", "final"].includes(v("tipo"));
    const escala = v("escala") || "0-20";
    const dados = {
      disciplina: v("disciplina"), periodo: Number(v("periodo")), tipo: v("tipo"), titulo: v("titulo"), data: v("data"), escala,
      observacao: v("observacao") || null, peso: lerNota(v("peso"), 100), nota: lerNota(v("nota"), maximoDe({ escala })),
    };
    DOMINIOS.forEach(([k]) => (dados[k] = formal ? lerNota(v(k)) : null));
    if (Number.isNaN(dados.nota)) return erroFicha(escala === "0-20" ? "A nota tem de ser um número de 0 a 20." : "A nota tem de ser um número.");
    if (DOMINIOS.some(([k]) => Number.isNaN(dados[k]))) return erroFicha("Saber Ser, Saber Fazer e Saber Saber têm de ser números de 0 a 20.");
    if (Number.isNaN(dados.peso)) return erroFicha("O peso tem de ser um número de 0 a 100.");
    if (!dados.disciplina || !dados.titulo || !dados.data) {
      ficha.querySelector(".ed-outros").open = true;
      return erroFicha("Preenche a disciplina, a designação e a data.");
    }
    if (dados.nota === null && !dados.observacao && !DOMINIOS.some(([k]) => dados[k] !== null)) {
      return erroFicha(fi.a.id ? "Sem nota nem comentário, usa antes o botão Apagar." : "Escreve pelo menos a nota.");
    }
    erroFicha("");
    ocuparFicha(true);
    try {
      // Só pode haver uma nota intercalar/final por aluno e disciplina.
      if (formal) {
        const mesmoSitio = (x) => A.momentoDe(x).id === A.momentoDe(dados).id && A.chaveDisciplina(x.disciplina) === A.chaveDisciplina(dados.disciplina);
        const mudouDeSitio = !fi.a.id || !mesmoSitio(fi.a);
        if (mudouDeSitio && (await AvaliacoesService.getByAluno(fi.a.aluno_id)).some((x) => x.id !== fi.a.id && mesmoSitio(x))) {
          ocuparFicha(false);
          return erroFicha(`Já existe uma nota de ${dados.disciplina} em ${A.momentoDe(dados).nome}. Edita essa em vez de criar outra.`);
        }
      }
      if (fi.a.id) await AvaliacoesService.update(fi.a.id, dados);
      else await AvaliacoesService.create({ ...fi.a, ...dados });
    } catch (err) {
      console.error(err);
      ocuparFicha(false);
      return erroFicha(`Não ficou guardado (${err.message || "erro de ligação"}). Tenta de novo.`);
    }
    concluirFicha();
  }

  async function apagarFicha() {
    if (fi.ocupado || !confirm("Apagar esta avaliação?")) return;
    ocuparFicha(true);
    try {
      await AvaliacoesService.delete(fi.a.id);
    } catch (err) {
      console.error(err);
      ocuparFicha(false);
      return erroFicha(`Não foi apagada (${err.message || "erro de ligação"}). Tenta de novo.`);
    }
    concluirFicha();
  }

  function concluirFicha() {
    ocuparFicha(false);
    fecharFicha();
    Promise.resolve(fi.aoGuardar?.()).catch(console.error);
  }

  return { abrir, uma };
})();
