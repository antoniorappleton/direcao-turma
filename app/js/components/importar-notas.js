// Janela "Importar notas": ficheiro Excel, dados colados ou modelo →
// pré-visualizar a pauta → guardar.
// A leitura do ficheiro está em js/utils/importar-avaliacoes.js; nada é
// escrito na base de dados antes de carregar em "Guardar".
//
//   ImportarNotas.abrir({ turmas, professor, aoGuardar, turmaInicial })
//   turmas: as turmas em que os alunos do ficheiro podem estar.
//   turmaInicial: turma pré-escolhida para o modelo Excel (opcional).
//
// Separadores de entrada: "Ficheiro Excel" (largar/escolher), "Colar do
// Excel" (caixa de texto + exemplo) e "Modelo e exemplo" (descarrega um
// .xlsx já com os alunos e as colunas certas).

const ImportarNotas = (() => {
  const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const nota = (v) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

  let raiz = null;
  let ctx = null; // { turmas, professor, aoGuardar }
  let alunos = [];
  let e = null; // estado da importação em curso
  let ui = null; // separador, texto colado e opções do modelo (duram enquanto a janela está aberta)

  const CAMPOS_MODELO = [["saber_ser", "Saber Ser"], ["saber_fazer", "Saber Fazer"], ["saber_saber", "Saber Saber"], ["nota", "Nota Final"], ["observacao", "Comentário"]];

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
      associacoes: new Map(), exemplo: false,
      erro: "", guardado: null, aTrabalhar: false,
    };
  }

  function uiInicial() {
    const inicial = ctx.turmas.find((t) => t.id === ctx.turmaInicial);
    return {
      entrada: "ficheiro",
      colado: "",
      turmasModelo: new Set((inicial ? [inicial] : ctx.turmas).map((t) => t.id)),
      disciplinasModelo: new Set(AnaliseNotas.DISCIPLINAS.map((d) => d.nome)),
      outraDisciplina: "",
      dominios: true,
      comentario: true,
    };
  }

  const nomeTurma = (t) => (/^\d/.test(String(t.nome)) ? t.nome : `${t.ano}.º ${t.nome}`);
  const turmasOrdenadas = () => [...ctx.turmas].sort((a, b) => a.ano - b.ano || String(a.nome).localeCompare(String(b.nome), "pt"));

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
    // O texto colado é guardado ao escrever, sem redesenhar (não perde o cursor).
    raiz.addEventListener("input", (ev) => {
      if (ev.target.dataset.campo === "colado") ui.colado = ev.target.value;
      else if (ev.target.dataset.campo === "outra") ui.outraDisciplina = ev.target.value;
    });
    raiz.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      raiz.querySelector(".imp-largar")?.classList.add("ativo");
    });
    raiz.addEventListener("dragleave", () => raiz.querySelector(".imp-largar")?.classList.remove("ativo"));
    raiz.addEventListener("drop", (ev) => {
      ev.preventDefault();
      if (ev.dataTransfer.files[0] && !e.aTrabalhar) lerFicheiro(ev.dataTransfer.files[0]);
      else if (!e.aTrabalhar && ev.dataTransfer.getData("text/plain").includes("\t")) receberColado(ev.dataTransfer.getData("text/plain"));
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
        ui.colado = texto;
        receberColado(texto);
      } else if (ficheiro) lerFicheiro(ficheiro);
    });
  }

  const aberta = () => raiz?.classList.contains("aberto");

  async function abrir(contexto) {
    montar();
    ctx = contexto;
    e = estadoInicial();
    ui = uiInicial();
    e.aTrabalhar = true;
    raiz.classList.add("aberto");
    desenhar();
    try {
      alunos = await AlunosService.getByTurmas(ctx.turmas.map((t) => t.id));
    } catch (err) {
      console.error(err);
      e.erro = "Não foi possível carregar os alunos. Feche a janela e tente de novo.";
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
      e.erro = "Não foi possível ler este ficheiro. Confirme que é um Excel (.xlsx, .xls, .ods ou .csv) e que tem ligação à internet.";
      desenhar();
    }
  }

  function receberColado(texto, { exemplo = false } = {}) {
    const linhas = ImportarAvaliacoes.lerColado(texto);
    if (!linhas.length) {
      e.erro = "A caixa está vazia. No Excel, selecione as células (com a linha de títulos), faça Ctrl+C e cole aqui com Ctrl+V.";
      return desenhar();
    }
    if (!linhas.some((l) => l.length > 1)) {
      e.erro = "Os dados colados não têm colunas. Copie diretamente do Excel (as colunas vêm separadas por tabulações).";
      return desenhar();
    }
    return receber(exemplo ? "exemplo" : "dados colados", [["dados colados", linhas]], { exemplo });
  }

  async function receber(origem, folhas, { exemplo = false } = {}) {
    const { periodo, tipo, data } = e;
    const eraTroca = e.folhas.length > 0;
    e = { ...estadoInicial(), origem, exemplo, data, periodo: eraTroca ? periodo : e.periodo, tipo: eraTroca ? null : tipo };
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
      e.erro = "Não foi possível comparar com as notas já guardadas. Tente de novo.";
    }
    e.aTrabalhar = false;
    recalcular();
  }

  function recalcular() {
    if (e.folhas.length) {
      e.resultado = ImportarAvaliacoes.construir({
        folhas: e.folhas, disciplinas: e.disciplinas, alunos, turmas: ctx.turmas,
        periodo: e.periodo, tipo: e.tipo, data: e.data, criadoPor: ctx.professor?.id, existentes: e.existentes,
        associacoes: e.associacoes,
      });
    }
    desenhar();
  }

  // Aluno escolhido à mão para uma linha não reconhecida: traz as notas que
  // já tem, para a comparação "nova / muda / já guardada" continuar certa.
  async function associar(texto, alunoId) {
    if (alunoId === "?") e.associacoes.delete(texto);
    else e.associacoes.set(texto, alunoId);
    if (alunoId && alunoId !== "?" && !e.existentes.some((x) => x.aluno_id === alunoId)) {
      e.aTrabalhar = true;
      desenhar();
      try {
        e.existentes = e.existentes.concat(await AvaliacoesService.getByAlunos([alunoId]));
      } catch (err) {
        console.error(err);
        e.associacoes.delete(texto);
        e.erro = "Não foi possível carregar as notas deste aluno. Tente de novo.";
      }
      e.aTrabalhar = false;
    }
    recalcular();
  }

  const aGuardar = () =>
    (e.resultado?.registos || []).filter((r) => r.estado !== "igual" && !e.alunosFora.has(r.aluno.id) && !e.colunasFora.has(r.chaveDisc));

  // --- Desenho ------------------------------------------------------------
  function desenhar() {
    const corpo = raiz.querySelector('[data-zona="corpo"]');
    const { scrollTop } = corpo;
    const grelha = corpo.querySelector(".nt-scroll")?.scrollLeft || 0;
    corpo.innerHTML = e.guardado ? htmlSucesso() : htmlOrigem() + (e.folhas.length ? htmlMomento() + htmlPrevisao() : "");
    if (!e.folhas.length && ui.entrada === "colar") {
      const caixa = corpo.querySelector("textarea[data-campo='colado']");
      if (caixa && !caixa.value) caixa.focus();
    }
    raiz.querySelector('[data-zona="rodape"]').innerHTML = htmlRodape();
    corpo.scrollTop = scrollTop;
    const nova = corpo.querySelector(".nt-scroll");
    if (nova) nova.scrollLeft = grelha;
  }

  function htmlOrigem() {
    const erro = e.erro ? `<div class="alert alert-error" role="alert">${esc(e.erro)}</div>` : "";
    if (e.folhas.length) {
      const ign = e.ignoradas.length ? ` <span class="imp-suave">(${e.ignoradas.map((f) => `"${esc(f.nome)}" ${f.motivo}`).join("; ")})</span>` : "";
      const nome = e.exemplo ? "Dados de exemplo" : e.origem === "dados colados" ? "Dados colados" : e.origem;
      const exemplo = e.exemplo
        ? '<div class="imp-aviso imp-aviso--atencao"><strong>Isto é só um exemplo</strong> para ver como funciona a pré-visualização: não é possível guardá-lo. Use o modelo Excel ou cole as suas notas.</div>'
        : "";
      return `${erro}<div class="imp-ficheiro"><span><strong>${esc(nome)}</strong> · ${plural(e.folhas.length, "folha", "folhas")} com notas${ign}</span>
        <button type="button" class="btn btn-secondary" data-acao="recomecar">Usar outros dados</button></div>${exemplo}`;
    }
    const sep = [["ficheiro", "Ficheiro Excel"], ["colar", "Colar do Excel"], ["modelo", "Modelo e exemplo"]];
    const abas = `<div class="imp-abas" role="tablist">${sep.map(([v, t]) => `<button type="button" role="tab" data-acao="entrada" data-valor="${v}" aria-selected="${ui.entrada === v}">${t}</button>`).join("")}</div>`;
    const passos = '<ol class="imp-passos"><li><strong>Dados</strong> ficheiro, colar ou modelo</li><li><strong>Momento</strong> período e tipo</li><li><strong>Pré-visualizar</strong> confirmar a pauta</li><li><strong>Guardar</strong></li></ol>';
    let conteudo = "";
    if (ui.entrada === "ficheiro") {
      conteudo = `<button type="button" class="imp-largar" data-acao="escolher" ${e.aTrabalhar ? "disabled" : ""}>
          <strong>${e.aTrabalhar ? "A preparar…" : "Largue aqui o Excel das notas"}</strong>
          <span>ou clique para o escolher (.xlsx, .xls, .ods, .csv)</span>
        </button>
        <p class="nt-nota">O ficheiro pode trazer várias turmas e várias folhas. Verá tudo antes de guardar. Não tem um ficheiro preparado? Use o separador <a href="#" data-acao="entrada" data-valor="modelo">Modelo e exemplo</a>.</p>`;
    } else if (ui.entrada === "colar") {
      conteudo = `<label class="imp-rotulo" for="impColado">Cole aqui as células copiadas do Excel (com a linha de títulos)</label>
        <textarea id="impColado" class="form-control imp-colar" data-campo="colado" rows="9" spellcheck="false" placeholder="No Excel: selecione a tabela (títulos incluídos) → Ctrl+C → clique aqui → Ctrl+V">${esc(ui.colado)}</textarea>
        <div class="imp-acoes">
          <button type="button" class="btn btn-primary" data-acao="analisar-colado" ${e.aTrabalhar ? "disabled" : ""}>${e.aTrabalhar ? "A preparar…" : "Pré-visualizar"}</button>
          <button type="button" class="btn btn-secondary" data-acao="exemplo" ${e.aTrabalhar || !alunos.length ? "disabled" : ""}>Experimentar com um exemplo</button>
          ${ui.colado ? '<button type="button" class="btn btn-secondary" data-acao="limpar-colado">Limpar</button>' : ""}
        </div>
        ${htmlDicasFormato()}`;
    } else {
      conteudo = htmlModelo();
    }
    return `${erro}${passos}${abas}<div class="imp-aba">${conteudo}</div>`;
  }

  function htmlDicasFormato() {
    return `<details class="imp-dicas"><summary>Como devem estar os dados?</summary>
        <ul>
          <li>Uma linha de <strong>títulos</strong> e, por baixo, <strong>um aluno por linha</strong> (coluna "Aluno" ou "Nome"; "N.º" é opcional mas ajuda a reconhecer o aluno).</li>
          <li>Por disciplina, colunas como <code>Português – Nota Final</code>, <code>Português – Saber Ser</code>, <code>Português – Comentário</code>.
            Também serve o nome da disciplina numa linha por cima de "Saber Ser | Saber Fazer | Saber Saber | Nota Final", ou uma pauta simples <code>Aluno | Português | Inglês | …</code>.</li>
          <li>Coluna "Turma" opcional: o ficheiro pode trazer várias turmas.</li>
          <li>Células em branco são normais e <strong>nunca apagam</strong> o que já está guardado. Decimais com vírgula ou ponto (<code>13,5</code>).</li>
          <li>Colunas como "Média", "Faltas" ou "Observações" gerais são ignoradas.</li>
        </ul>
      </details>`;
  }

  function htmlModelo() {
    const turmas = turmasOrdenadas();
    const marca = (campo, chave, ativo, texto) => `<label class="imp-check"><input type="checkbox" data-campo="${campo}" data-chave="${esc(chave)}" ${ativo ? "checked" : ""} /> ${texto}</label>`;
    const exemploAlunos = alunos.filter((a) => ui.turmasModelo.has(a.turma_id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt")).slice(0, 2);
    const nomes = exemploAlunos.length ? exemploAlunos : [{ numero_interno: "117", nome: "Ana Silva" }, { numero_interno: "118", nome: "João Santos" }];
    const valores = [["15", "14", "13", "14", "Muito participativa."], ["12", "9", "", "10", ""]];
    const titulos = CAMPOS_MODELO.filter(([c]) => campoNoModelo(c)).map(([, t]) => t);
    const tabelaExemplo = `<div class="nt-scroll"><table class="imp-exemplo">
        <thead><tr><th>N.º</th><th>Aluno</th>${titulos.map((t) => `<th>Português – ${t}</th>`).join("")}</tr></thead>
        <tbody>${nomes.map((a, i) => `<tr><td>${esc(a.numero_interno ?? "")}</td><td>${esc(a.nome)}</td>${CAMPOS_MODELO.map(([c], j) => (campoNoModelo(c) ? `<td>${esc(valores[i][j])}</td>` : "")).join("")}</tr>`).join("")}</tbody>
      </table></div>`;
    const nTurmas = ui.turmasModelo.size;
    const nDisc = ui.disciplinasModelo.size + (ui.outraDisciplina.trim() ? 1 : 0);
    return `<div class="imp-modelo">
        <div>
          <h3>1. Descarregue o modelo</h3>
          <p class="nt-nota">Um Excel com uma folha por turma, os alunos já preenchidos e uma coluna para cada nota. Preencha, guarde e largue-o no separador "Ficheiro Excel".</p>
          ${turmas.length > 1 ? `<span class="imp-rotulo">Turmas <button type="button" class="imp-link" data-acao="modelo-todas" data-valor="turmas">todas</button> · <button type="button" class="imp-link" data-acao="modelo-nenhuma" data-valor="turmas">nenhuma</button></span>
          <div class="imp-checks">${turmas.map((t) => marca("modelo-turma", t.id, ui.turmasModelo.has(t.id), esc(nomeTurma(t)))).join("")}</div>` : ""}
          <span class="imp-rotulo">Disciplinas <button type="button" class="imp-link" data-acao="modelo-todas" data-valor="disciplinas">todas</button> · <button type="button" class="imp-link" data-acao="modelo-nenhuma" data-valor="disciplinas">nenhuma</button></span>
          <div class="imp-checks">${AnaliseNotas.DISCIPLINAS.map((d) => marca("modelo-disciplina", d.nome, ui.disciplinasModelo.has(d.nome), esc(d.nome))).join("")}</div>
          <label class="imp-rotulo" for="impOutra">Outra disciplina (opcional)</label>
          <input id="impOutra" class="form-control imp-outra" data-campo="outra" value="${esc(ui.outraDisciplina)}" placeholder="Ex: Filosofia" />
          <span class="imp-rotulo">Colunas por disciplina</span>
          <div class="imp-checks">
            ${marca("modelo-dominios", "", ui.dominios, "Saber Ser, Saber Fazer e Saber Saber")}
            ${marca("modelo-comentario", "", ui.comentario, "Comentário")}
            <span class="imp-suave">Nota Final vai sempre.</span>
          </div>
          <button type="button" class="btn btn-primary" data-acao="descarregar-modelo" ${nTurmas && nDisc && !e.aTrabalhar ? "" : "disabled"}>Descarregar modelo Excel</button>
          ${nTurmas && nDisc ? "" : '<p class="nt-nota">Escolha pelo menos uma turma e uma disciplina.</p>'}
        </div>
        <div>
          <h3>2. Exemplo preenchido</h3>
          <p class="nt-nota">É assim que o modelo fica depois de preenchido (só Português, para ser curto). Pode deixar células em branco.</p>
          ${tabelaExemplo}
          <button type="button" class="btn btn-secondary" data-acao="exemplo" ${e.aTrabalhar || !alunos.length ? "disabled" : ""}>Ver a pré-visualização deste exemplo</button>
          ${htmlDicasFormato()}
        </div>
      </div>`;
  }

  const campoNoModelo = (c) => c === "nota" || (c === "observacao" ? ui.comentario : ui.dominios);

  function disciplinasDoModelo() {
    const lista = AnaliseNotas.DISCIPLINAS.map((d) => d.nome).filter((n) => ui.disciplinasModelo.has(n));
    const outra = ui.outraDisciplina.trim();
    if (outra && !lista.some((n) => AnaliseNotas.chaveDisciplina(n) === AnaliseNotas.chaveDisciplina(outra))) lista.push(outra);
    return lista;
  }

  async function descarregarModelo() {
    e.aTrabalhar = true;
    e.erro = "";
    desenhar();
    try {
      await carregarScript(XLSX_URL, () => window.XLSX);
      const disciplinas = disciplinasDoModelo();
      const campos = CAMPOS_MODELO.filter(([c]) => campoNoModelo(c));
      const titulos = ["N.º", "Aluno", ...disciplinas.flatMap((d) => campos.map(([, t]) => `${d} – ${t}`))];
      const livro = XLSX.utils.book_new();
      const usados = new Set();
      turmasOrdenadas().filter((t) => ui.turmasModelo.has(t.id)).forEach((t) => {
        const daTurma = alunos.filter((a) => a.turma_id === t.id).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
        const linhas = [titulos, ...daTurma.map((a) => [a.numero_interno ?? "", a.nome, ...titulos.slice(2).map(() => "")])];
        const folha = XLSX.utils.aoa_to_sheet(linhas);
        folha["!cols"] = titulos.map((_, i) => ({ wch: i === 0 ? 6 : i === 1 ? 34 : 14 }));
        folha["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: linhas.length - 1, c: titulos.length - 1 } }) };
        // Nome da folha = turma (o Excel aceita 31 caracteres, sem []:*?/\).
        let nome = nomeTurma(t).replace(/[[\]:*?/\\]/g, "-").slice(0, 31);
        for (let i = 2; usados.has(nome); i++) nome = `${nomeTurma(t).slice(0, 27)} (${i})`;
        usados.add(nome);
        XLSX.utils.book_append_sheet(livro, folha, nome);
      });
      const anos = [...new Set(ctx.turmas.filter((t) => ui.turmasModelo.has(t.id)).map((t) => t.ano))];
      XLSX.writeFile(livro, `Modelo de notas${anos.length === 1 ? ` - ${anos[0]}.º ano` : ""}.xlsx`);
    } catch (err) {
      console.error(err);
      e.erro = "Não foi possível criar o modelo. Verifique a ligação à internet e tente de novo.";
    }
    e.aTrabalhar = false;
    desenhar();
  }

  // Exemplo com dois alunos reais (para o aluno ser reconhecido e a
  // pré-visualização mostrar como fica); nunca pode ser guardado.
  function textoExemplo() {
    const lista = alunos.filter((a) => ui.turmasModelo.has(a.turma_id));
    const base = (lista.length ? lista : alunos).slice().sort((a, b) => a.nome.localeCompare(b.nome, "pt")).slice(0, 2);
    const linhas = [
      ["N.º", "Aluno", "Português – Saber Ser", "Português – Saber Fazer", "Português – Saber Saber", "Português – Nota Final", "Português – Comentário", "Matemática – Nota Final"],
      ...base.map((a, i) => [a.numero_interno ?? "", a.nome, ...(i === 0 ? ["15", "14", "13", "14", "Muito participativa.", "16"] : ["12", "9", "", "10", "", "11,5"])]),
    ];
    return linhas.map((l) => l.join("\t")).join("\n");
  }

  function htmlMomento() {
    const seg = (campo, opcoes) =>
      `<div class="imp-seg" role="group">${opcoes.map(([v, t]) => `<button type="button" data-acao="${campo}" data-valor="${v}" aria-pressed="${String(e[campo]) === String(v)}">${t}</button>`).join("")}</div>`;
    const tipos = e.periodo === 3 ? [["final", "Final"]] : [["intercalar", "Intercalar"], ["final", "Final"]];
    return `<div class="imp-momento ${e.tipo ? "" : "imp-falta"}">
        <div><span class="imp-rotulo">Período</span>${seg("periodo", [[1, "1.º"], [2, "2.º"], [3, "3.º"]])}</div>
        <div><span class="imp-rotulo">Que notas são?</span>${seg("tipo", tipos)}</div>
        <div><label class="imp-rotulo" for="impData">Data</label><input type="date" id="impData" class="form-control" data-campo="data" value="${e.data}" /></div>
        ${e.tipo ? "" : '<p class="imp-pede">Indique se são notas intercalares ou finais para ver a pauta.</p>'}
      </div>`;
  }

  function htmlAvisos() {
    const { naoEncontrados, avisos, registos } = e.resultado;
    const blocos = [];
    if (naoEncontrados.length) {
      const opcoes = turmasOrdenadas()
        .map((t) => {
          const daTurma = alunos.filter((a) => a.turma_id === t.id).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
          return daTurma.length ? `<optgroup label="${esc(nomeTurma(t))}">${daTurma.map((a) => `<option value="${a.id}">${esc(a.nome)}${a.numero_interno ? ` (${esc(a.numero_interno)})` : ""}</option>`).join("")}</optgroup>` : "";
        })
        .join("");
      blocos.push(`<div class="imp-aviso imp-aviso--erro"><strong>${plural(naoEncontrados.length, "aluno não reconhecido", "alunos não reconhecidos")}</strong> — escolha a quem pertence cada linha, ou ignore-a (até lá, as notas destas linhas não são guardadas):
        <div class="imp-associar">${naoEncontrados.map((t) => `<label><span>${esc(t)}</span><select class="form-control" data-campo="associar" data-chave="${esc(t)}"><option value="?">— escolher aluno —</option><option value="">Ignorar esta linha</option>${opcoes}</select></label>`).join("")}</div></div>`);
    }
    if (e.associacoes.size) {
      const nomeDe = (id) => (id ? alunos.find((a) => a.id === id)?.nome || "?" : "ignorada");
      blocos.push(`<div class="imp-aviso"><strong>Associações feitas por si:</strong> ${[...e.associacoes].map(([t, id]) => `${esc(t)} → ${esc(nomeDe(id))} <button type="button" class="imp-link" data-acao="desassociar" data-valor="${esc(t)}">desfazer</button>`).join(" · ")}</div>`);
    }
    const erros = avisos.filter((a) => a.tipo === "erro");
    if (erros.length) blocos.push(`<div class="imp-aviso imp-aviso--erro"><strong>Verifique:</strong><ul>${erros.map((a) => `<li>${esc(a.texto)}</li>`).join("")}</ul></div>`);
    const mudaNota = registos.filter((r) => r.estado === "muda" && "nota" in r.alteracoes && r.existente.nota !== null).length;
    if (mudaNota >= 5 && mudaNota > registos.length / 2) {
      blocos.push(`<div class="imp-aviso imp-aviso--atencao"><strong>Atenção:</strong> este ficheiro substitui ${mudaNota} notas já guardadas em "${AnaliseNotas.momento(e.periodo, e.tipo).nome}". Confirme que o período e o tipo estão certos.</div>`);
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
          <strong>O ficheiro não diz o nome das disciplinas.</strong> Confirme a ordem (deixe em branco para ignorar):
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
      ${alunosFich.length ? `<div class="imp-legenda"><span><i class="imp-nova"></i>Nova</span><span><i class="imp-muda"></i>Muda</span><span><i class="imp-igual"></i>Já guardada</span><span><i class="imp-coment"></i>Com comentário</span><span class="imp-suave">Clique numa nota para a ver ou corrigir; retire o visto para não importar.</span></div>${tabela}${det}` : ""}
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
    const pode = lista.length && e.confirmado && !e.aTrabalhar && !e.exemplo;
    const falta = !e.confirmado ? " · falta confirmar as disciplinas" : e.exemplo ? " · exemplo: não é guardado" : "";
    return `<span>${resumo || "Nada para guardar"}${falta}</span>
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
    else if (acao === "entrada") {
      ev.preventDefault();
      ui.entrada = valor;
      e.erro = "";
      desenhar();
    } else if (acao === "analisar-colado") receberColado(ui.colado);
    else if (acao === "limpar-colado") {
      ui.colado = "";
      desenhar();
    } else if (acao === "exemplo") {
      ui.entrada = "colar";
      ui.colado = textoExemplo();
      receberColado(ui.colado, { exemplo: true });
    } else if (acao === "recomecar") {
      const { periodo, tipo, data } = e;
      e = { ...estadoInicial(), periodo, tipo, data };
      desenhar();
    } else if (acao === "descarregar-modelo") descarregarModelo();
    else if (acao === "modelo-todas" || acao === "modelo-nenhuma") {
      const todos = valor === "turmas" ? ctx.turmas.map((t) => t.id) : AnaliseNotas.DISCIPLINAS.map((d) => d.nome);
      const alvoSet = valor === "turmas" ? ui.turmasModelo : ui.disciplinasModelo;
      alvoSet.clear();
      if (acao === "modelo-todas") todos.forEach((x) => alvoSet.add(x));
      desenhar();
    } else if (acao === "desassociar") associar(valor, "?");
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
    } else if (campo === "associar") {
      associar(chave, ev.target.value);
    } else if (campo === "modelo-turma" || campo === "modelo-disciplina") {
      const alvoSet = campo === "modelo-turma" ? ui.turmasModelo : ui.disciplinasModelo;
      alvoSet[ev.target.checked ? "add" : "delete"](chave);
      desenhar();
    } else if (campo === "modelo-dominios" || campo === "modelo-comentario") {
      ui[campo === "modelo-dominios" ? "dominios" : "comentario"] = ev.target.checked;
      desenhar();
    } else if (campo === "outra") {
      desenhar();
    } else if (campo === "coluna" || campo === "aluno") {
      e[campo === "coluna" ? "colunasFora" : "alunosFora"][ev.target.checked ? "delete" : "add"](chave);
      desenhar();
    }
  }

  async function guardar() {
    if (e.exemplo) return;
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
      e.erro = `Nem tudo ficou guardado (${err.message || "erro de ligação"}). Volte a carregar os mesmos dados: o que já entrou não é repetido.`;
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
