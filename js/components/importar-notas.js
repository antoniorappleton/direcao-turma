// Janela "Importar notas": largar o Excel → ver a pauta → guardar.
// A leitura do ficheiro está em js/utils/importar-avaliacoes.js; nada é
// escrito na base de dados antes de carregar em "Guardar".
//
//   ImportarNotas.abrir({ turmas, professor, aoGuardar })
//   turmas: as turmas em que os alunos do ficheiro podem estar.

const ImportarNotas = (() => {
  const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const nota = (v) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

  let raiz = null;
  let ctx = null; // { turmas, professor, aoGuardar }
  let alunos = [];
  let e = null; // estado da importação em curso

  function carregarScript(url, pronto) {
    if (pronto()) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = url;
      s.onload = ok;
      s.onerror = () => falha(new Error("Sem ligação para carregar o leitor de Excel."));
      document.head.appendChild(s);
    });
  }

  function periodoDeHoje() {
    const mes = new Date().getMonth() + 1;
    return mes >= 9 ? 1 : mes <= 3 ? 2 : 3;
  }

  function estadoInicial() {
    return {
      origem: "", folhas: [], ignoradas: [], disciplinas: new Map(), confirmado: true,
      periodo: periodoDeHoje(), tipo: null, data: todayIso(),
      existentes: [], resultado: null, alunosFora: new Set(), colunasFora: new Set(),
      erro: "", guardado: null, aTrabalhar: false,
    };
  }

  // --- Janela -------------------------------------------------------------
  function montar() {
    if (raiz) return;
    raiz = document.createElement("div");
    raiz.className = "dt-modal-overlay";
    raiz.innerHTML = `
      <div class="dt-modal dt-modal--full" role="dialog" aria-modal="true" aria-labelledby="impTitulo">
        <div class="dt-aval-header">
          <div><div class="dt-eyebrow">Avaliações</div><h2 id="impTitulo" style="margin: 2px 0 0">Importar notas</h2></div>
          <button type="button" class="icon-btn" data-acao="fechar" title="Fechar" aria-label="Fechar">✕</button>
        </div>
        <div class="dt-aval-body" data-zona="corpo"></div>
        <div class="imp-rodape" data-zona="rodape"></div>
        <input type="file" accept=".xlsx,.xls,.xlsm,.ods,.csv" hidden />
      </div>`;
    document.body.appendChild(raiz);
    raiz.addEventListener("click", aoClicar);
    raiz.addEventListener("change", aoMudar);
    raiz.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      raiz.querySelector(".imp-largar")?.classList.add("ativo");
    });
    raiz.addEventListener("dragleave", () => raiz.querySelector(".imp-largar")?.classList.remove("ativo"));
    raiz.addEventListener("drop", (ev) => {
      ev.preventDefault();
      if (ev.dataTransfer.files[0] && !e.aTrabalhar) lerFicheiro(ev.dataTransfer.files[0]);
    });
    // window + captura: chega antes dos atalhos das janelas que estão por baixo.
    window.addEventListener("keydown", (ev) => {
      if (!aberta() || ev.key !== "Escape") return;
      ev.stopImmediatePropagation();
      fechar();
    }, true);
    window.addEventListener("paste", (ev) => {
      if (!aberta() || e.aTrabalhar || /INPUT|TEXTAREA/.test(ev.target.tagName)) return;
      const ficheiro = ev.clipboardData.files[0];
      const texto = ev.clipboardData.getData("text/plain");
      if (texto.includes("\t")) {
        ev.preventDefault();
        receber("dados colados", [["dados colados", ImportarAvaliacoes.lerColado(texto)]]);
      } else if (ficheiro) lerFicheiro(ficheiro);
    });
  }

  const aberta = () => raiz?.classList.contains("aberto");

  async function abrir(contexto) {
    montar();
    ctx = contexto;
    e = estadoInicial();
    e.aTrabalhar = true;
    raiz.classList.add("aberto");
    desenhar();
    try {
      alunos = await AlunosService.getByTurmas(ctx.turmas.map((t) => t.id));
    } catch (err) {
      console.error(err);
      e.erro = "Não foi possível carregar os alunos. Fecha e tenta de novo.";
    }
    e.aTrabalhar = false;
    desenhar();
  }

  function fechar() {
    if (!e.aTrabalhar) raiz.classList.remove("aberto");
  }

  // --- Entrada de dados ---------------------------------------------------
  async function lerFicheiro(ficheiro) {
    try {
      await carregarScript(XLSX_URL, () => window.XLSX);
      const livro = XLSX.read(new Uint8Array(await ficheiro.arrayBuffer()), { type: "array" });
      const folhas = livro.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(livro.Sheets[n], { header: 1, raw: true, defval: null })]);
      await receber(ficheiro.name, folhas);
    } catch (err) {
      console.error(err);
      e.erro = "Não consegui ler este ficheiro. Confirma que é um Excel (.xlsx) e que tens ligação à internet.";
      desenhar();
    }
  }

  async function receber(origem, folhas) {
    const { periodo, tipo, data } = e;
    const eraTroca = e.folhas.length > 0;
    e = { ...estadoInicial(), origem, data, periodo: eraTroca ? periodo : e.periodo, tipo: eraTroca ? null : tipo };
    const lidas = folhas.map(([nome, linhas]) => ImportarAvaliacoes.interpretarFolha(nome, linhas));
    e.folhas = lidas.filter((f) => !f.motivo);
    e.ignoradas = lidas.filter((f) => f.motivo);
    if (!e.folhas.length) {
      e.erro = 'Não encontrei notas aqui. A folha precisa de uma linha de títulos com os alunos e, por disciplina, "Nota Final" (e, se houver, Saber Ser, Saber Fazer, Saber Saber e Comentário).';
      return desenhar();
    }
    e.folhas.forEach((f) => f.colunas.forEach((c) => {
      if (!e.disciplinas.has(c.chave)) e.disciplinas.set(c.chave, c.disciplina ? AnaliseNotas.nomeDisciplina(c.disciplina) : c.sugestao || "");
    }));
    e.confirmado = [...e.disciplinas.keys()].every((k) => k.startsWith("d:"));
    const pista = ImportarAvaliacoes.adivinhar(origem);
    if (pista.periodo) e.periodo = pista.periodo;
    if (pista.tipo) e.tipo = pista.tipo;

    e.aTrabalhar = true;
    desenhar();
    try {
      const ids = new Set();
      e.folhas.forEach((f) => f.alunos.forEach((r) => {
        const a = ImportarAvaliacoes.encontrarAluno(alunos, r);
        if (a) ids.add(a.id);
      }));
      e.existentes = await AvaliacoesService.getByAlunos([...ids]);
    } catch (err) {
      console.error(err);
      e.folhas = [];
      e.erro = "Não foi possível comparar com as notas já guardadas. Tenta de novo.";
    }
    e.aTrabalhar = false;
    recalcular();
  }

  function recalcular() {
    if (e.folhas.length) {
      e.resultado = ImportarAvaliacoes.construir({
        folhas: e.folhas, disciplinas: e.disciplinas, alunos, turmas: ctx.turmas,
        periodo: e.periodo, tipo: e.tipo, data: e.data, criadoPor: ctx.professor?.id, existentes: e.existentes,
      });
    }
    desenhar();
  }

  const aGuardar = () =>
    (e.resultado?.registos || []).filter((r) => r.estado !== "igual" && !e.alunosFora.has(r.aluno.id) && !e.colunasFora.has(r.chaveDisc));

  // --- Desenho ------------------------------------------------------------
  function desenhar() {
    const corpo = raiz.querySelector('[data-zona="corpo"]');
    const { scrollTop } = corpo;
    const grelha = corpo.querySelector(".nt-scroll")?.scrollLeft || 0;
    corpo.innerHTML = e.guardado ? htmlSucesso() : htmlOrigem() + (e.folhas.length ? htmlMomento() + htmlPrevisao() : "");
    raiz.querySelector('[data-zona="rodape"]').innerHTML = htmlRodape();
    corpo.scrollTop = scrollTop;
    const nova = corpo.querySelector(".nt-scroll");
    if (nova) nova.scrollLeft = grelha;
  }

  function htmlOrigem() {
    const erro = e.erro ? `<div class="alert alert-error" role="alert">${esc(e.erro)}</div>` : "";
    if (e.folhas.length) {
      const ign = e.ignoradas.length ? ` <span class="imp-suave">(${e.ignoradas.map((f) => `"${esc(f.nome)}" ${f.motivo}`).join("; ")})</span>` : "";
      return `${erro}<div class="imp-ficheiro"><span><strong>${esc(e.origem)}</strong> · ${plural(e.folhas.length, "folha", "folhas")} com notas${ign}</span>
        <button type="button" class="btn btn-secondary" data-acao="escolher">Trocar ficheiro</button></div>`;
    }
    return `${erro}<button type="button" class="imp-largar" data-acao="escolher" ${e.aTrabalhar ? "disabled" : ""}>
        <strong>${e.aTrabalhar ? "A preparar…" : "Larga aqui o Excel das notas"}</strong>
        <span>ou clica para o escolher, ou copia as células no Excel e faz Ctrl+V aqui</span>
      </button>
      <p class="nt-nota">O ficheiro pode trazer várias turmas. Vais ver tudo antes de guardar.</p>`;
  }

  function htmlMomento() {
    const seg = (campo, opcoes) =>
      `<div class="imp-seg" role="group">${opcoes.map(([v, t]) => `<button type="button" data-acao="${campo}" data-valor="${v}" aria-pressed="${String(e[campo]) === String(v)}">${t}</button>`).join("")}</div>`;
    const tipos = e.periodo === 3 ? [["final", "Final"]] : [["intercalar", "Intercalar"], ["final", "Final"]];
    return `<div class="imp-momento ${e.tipo ? "" : "imp-falta"}">
        <div><span class="imp-rotulo">Período</span>${seg("periodo", [[1, "1.º"], [2, "2.º"], [3, "3.º"]])}</div>
        <div><span class="imp-rotulo">Que notas são?</span>${seg("tipo", tipos)}</div>
        <div><label class="imp-rotulo" for="impData">Data</label><input type="date" id="impData" class="form-control" data-campo="data" value="${e.data}" /></div>
        ${e.tipo ? "" : '<p class="imp-pede">Escolhe se são notas intercalares ou finais para ver a pauta.</p>'}
      </div>`;
  }

  function htmlAvisos() {
    const { naoEncontrados, avisos, registos } = e.resultado;
    const blocos = [];
    if (naoEncontrados.length) {
      blocos.push(`<div class="imp-aviso imp-aviso--erro"><strong>${plural(naoEncontrados.length, "aluno não encontrado", "alunos não encontrados")} nas tuas turmas</strong> (as notas não vão ser guardadas): ${naoEncontrados.map(esc).join(", ")}.</div>`);
    }
    const erros = avisos.filter((a) => a.tipo === "erro");
    if (erros.length) blocos.push(`<div class="imp-aviso imp-aviso--erro"><strong>Verifica:</strong><ul>${erros.map((a) => `<li>${esc(a.texto)}</li>`).join("")}</ul></div>`);
    const mudaNota = registos.filter((r) => r.estado === "muda" && "nota" in r.alteracoes && r.existente.nota !== null).length;
    if (mudaNota >= 5 && mudaNota > registos.length / 2) {
      blocos.push(`<div class="imp-aviso imp-aviso--atencao"><strong>Atenção:</strong> este ficheiro substitui ${mudaNota} notas já guardadas em "${AnaliseNotas.momento(e.periodo, e.tipo).nome}". Confirma que o período e o tipo estão certos.</div>`);
    }
    const infos = [...new Set(avisos.filter((a) => a.tipo === "info").map((a) => a.texto))];
    if (infos.length) blocos.push(`<details class="imp-aviso"><summary>${plural(infos.length, "aluno está noutra turma", "alunos estão noutra turma")} face ao ficheiro (as notas ficam na turma certa)</summary><ul>${infos.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`);
    return blocos.join("");
  }

  function htmlPrevisao() {
    if (!e.tipo || !e.resultado) return e.aTrabalhar ? '<p class="nt-nota">A comparar com as notas já guardadas…</p>' : "";
    const { registos } = e.resultado;

    // Colunas do ficheiro, por disciplina, pela ordem em que aparecem.
    const cols = new Map();
    e.folhas.forEach((f) => f.colunas.forEach((c) => cols.has(c.chave) || cols.set(c.chave, c)));
    const colunas = [...cols.values()].map((c) => {
      const disciplina = e.disciplinas.get(c.chave);
      return { ...c, escolhida: disciplina, chaveDisc: AnaliseNotas.chaveDisciplina(disciplina) };
    });
    const comDados = new Set(registos.map((r) => r.chaveDisc));
    const semNome = colunas.filter((c) => c.chave.startsWith("b:"));
    const visiveis = colunas.filter((c, i) => c.escolhida && comDados.has(c.chaveDisc) && colunas.findIndex((x) => x.chaveDisc === c.chaveDisc) === i);
    const vazias = colunas.filter((c) => c.escolhida && !comDados.has(c.chaveDisc)).map((c) => c.escolhida);

    const mapa = semNome.length
      ? `<div class="imp-aviso imp-aviso--atencao">
          <strong>O ficheiro não diz o nome das disciplinas.</strong> Confirma a ordem (deixa em branco para ignorar):
          <div class="imp-mapa">${semNome.map((c) => `<label><span>${c.bloco}.º bloco</span><input class="form-control" list="impDisciplinas" data-campo="disciplina" data-chave="${esc(c.chave)}" value="${esc(c.escolhida)}" /></label>`).join("")}</div>
          <datalist id="impDisciplinas">${AnaliseNotas.DISCIPLINAS.map((d) => `<option value="${d.nome}"></option>`).join("")}</datalist>
          <label class="imp-confirma"><input type="checkbox" data-campo="confirmado" ${e.confirmado ? "checked" : ""} /> As disciplinas estão pela ordem certa</label>
        </div>`
      : "";

    const porId = new Map(registos.map((r) => [r.id, r]));
    const alunosFich = [...new Map(registos.map((r) => [r.aluno.id, r.aluno])).values()];
    const turmas = ctx.turmas.filter((t) => alunosFich.some((a) => a.turma_id === t.id)).sort((a, b) => a.ano - b.ano || a.nome.localeCompare(b.nome, "pt"));

    const celula = (a, c) => {
      const r = porId.get(`${a.id}|${c.chaveDisc}`);
      const fora = e.alunosFora.has(a.id) || e.colunasFora.has(c.chaveDisc) ? " imp-fora" : "";
      if (!r) return `<td class="nt-num nt-vazia${fora}">—</td>`;
      const v = r.valores;
      const atual = v.nota ?? r.existente?.nota ?? null;
      const antes = r.estado === "muda" && "nota" in r.alteracoes && r.existente.nota !== null ? `<s>${nota(r.existente.nota)}</s> ` : "";
      const extra = v.observacao ? '<i class="imp-coment" title="Tem comentário"></i>' : "";
      return `<td class="nt-num imp-${r.estado}${fora}"><button type="button" data-acao="detalhe" data-id="${esc(r.id)}" aria-pressed="${e.detalhe === r.id}">${antes}<span class="${atual !== null && atual < 10 ? "nt-neg" : ""}">${atual === null ? "s/ nota" : nota(atual)}</span>${extra}</button></td>`;
    };
    const tabela = `<div class="nt-scroll"><table class="imp-pauta">
      <thead><tr><th>Aluno</th>${visiveis.map((c) => `<th class="nt-num"><label title="${esc(c.escolhida)}"><input type="checkbox" data-campo="coluna" data-chave="${esc(c.chaveDisc)}" ${e.colunasFora.has(c.chaveDisc) ? "" : "checked"} /> ${esc(AnaliseNotas.abreviar(c.escolhida))}</label></th>`).join("")}</tr></thead>
      ${turmas.map((t) => `<tbody><tr class="imp-turma"><td colspan="${visiveis.length + 1}">${t.ano}.º ${esc(t.nome)}</td></tr>
        ${alunosFich.filter((a) => a.turma_id === t.id).sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map((a) => `<tr><td><label><input type="checkbox" data-campo="aluno" data-chave="${a.id}" ${e.alunosFora.has(a.id) ? "" : "checked"} /> ${esc(a.nome)}</label></td>${visiveis.map((c) => celula(a, c)).join("")}</tr>`).join("")}</tbody>`).join("")}
      </table></div>`;

    const sel = porId.get(e.detalhe);
    const det = sel
      ? `<div class="imp-detalhe"><strong>${esc(sel.aluno.nome)} · ${esc(sel.disciplina)}</strong>
          <div class="imp-editar">${[["nota", "Nota"], ["saber_ser", "Saber Ser"], ["saber_fazer", "Saber Fazer"], ["saber_saber", "Saber Saber"]]
            .filter(([c]) => c in sel.origem.campos)
            .map(([c, r]) => `<label><span>${r}</span><input class="form-control" inputmode="decimal" autocomplete="off" data-campo="valor" data-chave="${c}" value="${nota(sel.valores[c])}" /></label>`)
            .join("")}</div>
          ${sel.estado === "muda" ? `<span>Muda: ${Object.keys(sel.alteracoes).map((c) => ({ nota: "nota", saber_ser: "Saber Ser", saber_fazer: "Saber Fazer", saber_saber: "Saber Saber", observacao: "comentário" })[c]).join(", ")}.</span>` : ""}
          ${sel.valores.observacao ? `<p>${esc(sel.valores.observacao)}</p>` : ""}</div>`
      : "";

    return `${mapa}${htmlAvisos()}
      ${alunosFich.length ? `<div class="imp-legenda"><span><i class="imp-nova"></i>Nova</span><span><i class="imp-muda"></i>Muda</span><span><i class="imp-igual"></i>Já guardada</span><span><i class="imp-coment"></i>Com comentário</span><span class="imp-suave">Clica numa nota para a ver ou corrigir; tira o visto para não importar.</span></div>${tabela}${det}` : ""}
      ${vazias.length ? `<p class="nt-nota">Sem notas no ficheiro: ${vazias.map(esc).join(", ")}.</p>` : ""}`;
  }

  function htmlRodape() {
    if (e.guardado) return '<button type="button" class="btn btn-primary" data-acao="fechar">Fechar</button>';
    if (!e.folhas.length || !e.resultado || !e.tipo) return "";
    const lista = aGuardar();
    const novas = lista.filter((r) => r.estado === "nova").length;
    const mudam = lista.length - novas;
    const iguais = e.resultado.registos.filter((r) => r.estado === "igual").length;
    const resumo = [novas && plural(novas, "nova", "novas"), mudam && plural(mudam, "alterada", "alteradas"), iguais && plural(iguais, "já guardada", "já guardadas")].filter(Boolean).join(" · ");
    const pode = lista.length && e.confirmado && !e.aTrabalhar;
    return `<span>${resumo || "Nada para guardar"}${e.confirmado ? "" : " · falta confirmar as disciplinas"}</span>
      <button type="button" class="btn btn-primary" data-acao="guardar" ${pode ? "" : "disabled"}>${e.aTrabalhar ? "A guardar…" : `Guardar em ${AnaliseNotas.momento(e.periodo, e.tipo).nome}`}</button>`;
  }

  function htmlSucesso() {
    return `<div class="imp-sucesso"><strong>Notas guardadas</strong>
      <p>${plural(e.guardado.novas, "nota nova", "notas novas")} e ${plural(e.guardado.mudam, "alterada", "alteradas")} em ${AnaliseNotas.momento(e.periodo, e.tipo).nome}.</p></div>`;
  }

  // --- Interação ----------------------------------------------------------
  function aoClicar(ev) {
    if (ev.target === raiz) return fechar();
    const alvo = ev.target.closest("[data-acao]");
    if (!alvo) return;
    const { acao, valor } = alvo.dataset;
    if (acao === "fechar") fechar();
    if (e.aTrabalhar) return;
    if (acao === "escolher") raiz.querySelector('input[type="file"]').click();
    else if (acao === "periodo") {
      e.periodo = Number(valor);
      if (e.periodo === 3) e.tipo = "final";
      recalcular();
    } else if (acao === "tipo") {
      e.tipo = valor;
      recalcular();
    } else if (acao === "detalhe") {
      e.detalhe = e.detalhe === alvo.dataset.id ? null : alvo.dataset.id;
      desenhar();
    } else if (acao === "guardar") guardar();
  }

  function aoMudar(ev) {
    const { campo, chave } = ev.target.dataset;
    if (ev.target.type === "file") {
      if (ev.target.files[0]) lerFicheiro(ev.target.files[0]);
      ev.target.value = "";
    } else if (campo === "data") {
      e.data = ev.target.value || todayIso();
      recalcular();
    } else if (campo === "valor") {
      // Corrigir uma nota do ficheiro antes de a guardar.
      const texto = ev.target.value.trim();
      const n = ImportarAvaliacoes.numero(texto);
      const r = e.resultado.registos.find((x) => x.id === e.detalhe);
      if (texto && !(n >= 0 && n <= 20)) {
        alert(`"${texto}" não é uma nota entre 0 e 20.`);
        ev.target.value = nota(r.valores[chave]);
        return;
      }
      r.origem.linha[r.origem.campos[chave]] = texto ? n : null;
      recalcular();
    } else if (campo === "disciplina") {
      e.disciplinas.set(chave, ev.target.value.trim());
      e.confirmado = false;
      recalcular();
    } else if (campo === "confirmado") {
      e.confirmado = ev.target.checked;
      desenhar();
    } else if (campo === "coluna" || campo === "aluno") {
      e[campo === "coluna" ? "colunasFora" : "alunosFora"][ev.target.checked ? "delete" : "add"](chave);
      desenhar();
    }
  }

  async function guardar() {
    const lista = aGuardar();
    const novas = lista.filter((r) => r.estado === "nova");
    const mudam = lista.filter((r) => r.estado === "muda");
    e.aTrabalhar = true;
    e.erro = "";
    desenhar();
    try {
      if (novas.length) await AvaliacoesService.createMany(novas.map((r) => r.linha));
      await Promise.all(mudam.map((r) => AvaliacoesService.update(r.existente.id, r.alteracoes)));
      e.guardado = { novas: novas.length, mudam: mudam.length };
    } catch (err) {
      console.error(err);
      e.erro = `Nem tudo ficou guardado (${err.message || "erro de ligação"}). Volta a largar o mesmo ficheiro: o que já entrou não é repetido.`;
      e.folhas = [];
      e.resultado = null;
    }
    e.aTrabalhar = false;
    desenhar();
    raiz.querySelector('[data-zona="corpo"]').scrollTop = 0;
    // À parte: uma falha a atualizar o ecrã não é uma falha a guardar.
    if (e.guardado) Promise.resolve(ctx.aoGuardar?.()).catch(console.error);
  }

  return { abrir };
})();
