// Seletor de momentos (intercalar / final) e gráficos de notas, partilhados
// por turma.html, aluno.html e turmas-leciono.html.

// Botões "1.º P · Intercalar", "1.º P · Final"...: um ligado mostra-o
// sozinho, vários ligados mostram-nos lado a lado. Um momento ainda sem
// notas aparece desativado, para se ver que falta importar.
function criarSeletorMomentos(el, aoMudar) {
  let presentes = [];
  let escolha = null; // null = automático: os dois formais mais recentes

  const selecionados = () => {
    const meus = escolha ? presentes.filter((m) => escolha.has(m.id)) : [];
    if (meus.length) return meus;
    const formais = presentes.filter((m) => m.formal);
    return formais.length ? formais.slice(-2) : presentes;
  };

  function desenhar() {
    const ids = new Set(selecionados().map((m) => m.id));
    const todos = new Map(presentes.map((m) => [m.id, m]));
    new Set(presentes.map((m) => m.periodo)).forEach((p) => {
      (p === 3 ? ["final"] : ["intercalar", "final"]).forEach((tipo) => {
        const m = AnaliseNotas.momento(p, tipo);
        if (!todos.has(m.id)) todos.set(m.id, { ...m, vazio: true });
      });
    });
    el.innerHTML = [...todos.values()]
      .sort((a, b) => a.ordem - b.ordem)
      .map((m) =>
        m.vazio
          ? `<button type="button" disabled title="Ainda não há notas importadas para este momento">${m.nome} (sem notas)</button>`
          : `<button type="button" data-id="${m.id}" aria-pressed="${ids.has(m.id)}">${m.nome}</button>`,
      )
      .join("") || '<span class="nt-nota" style="margin: 0">Sem notas</span>';
  }

  el.addEventListener("click", (ev) => {
    const id = ev.target.closest("[data-id]")?.dataset.id;
    if (!id) return;
    const ids = new Set(selecionados().map((m) => m.id));
    if (!ids.delete(id)) ids.add(id);
    if (!ids.size) return; // fica sempre pelo menos um
    escolha = ids;
    desenhar();
    aoMudar();
  });

  return {
    atualizar(avaliacoes) {
      presentes = AnaliseNotas.momentosPresentes(avaliacoes);
      desenhar();
    },
    selecionados,
    // Cor de cada momento: fixa, não muda ao ligar/desligar outros.
    cor: (m) => NotasDashboard.CORES[presentes.findIndex((x) => x.id === m.id) % NotasDashboard.CORES.length],
    inclui: (a) => selecionados().some((m) => m.id === AnaliseNotas.momentoDe(a).id),
  };
}

const NotasDashboard = {
  // Fixas (não vêm do tema): as cores da marca não se distinguem em gráfico.
  CORES: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"],
  POSITIVA: "#0ca30c",
  NEGATIVA: "#d03b3b",
  graficos: new Map(),

  css: (nome) => getComputedStyle(document.body).getPropertyValue(nome).trim(),

  // Valor escrito ao lado/por cima de cada barra.
  rotulos: {
    id: "rotulos",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      ctx.save();
      ctx.font = `600 11px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillStyle = NotasDashboard.css("--text-main");
      chart.data.datasets.forEach((ds, i) => {
        chart.getDatasetMeta(i).data.forEach((barra, j) => {
          if (!Number.isFinite(ds.data[j])) return;
          const { x, y } = barra.tooltipPosition();
          const deitado = chart.options.indexAxis === "y";
          ctx.textAlign = deitado ? "left" : "center";
          ctx.textBaseline = deitado ? "middle" : "bottom";
          ctx.fillText(AnaliseNotas.formatar(ds.data[j]), x + (deitado ? 6 : 0), y - (deitado ? 0 : 4));
        });
      });
      ctx.restore();
    },
  },

  desenhar(id, config, altura) {
    if (!window.Chart) return;
    const canvas = document.getElementById(id);
    if (altura) canvas.parentElement.style.height = `${altura}px`;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = this.css("--text-muted");
    this.graficos.get(id)?.destroy();
    this.graficos.set(id, new Chart(canvas, config));
  },

  // Quatro números do topo; com vários momentos, "14,0 → 14,4".
  resumo(prefixo, avaliacoes, seletor) {
    const momentos = seletor.selecionados();
    const por = (f) => momentos.map((m) => f([...AnaliseNotas.notasDoMomento(avaliacoes, m.id).values()], m)).join(" → ") || "—";
    const escrever = (nome, texto) => {
      const el = document.getElementById(prefixo + nome);
      el.textContent = texto;
      el.title = momentos.map((m) => m.nome).join(" → ");
    };
    escrever("Media", por((n) => AnaliseNotas.formatar(AnaliseNotas.media(n))));
    escrever("Count", por((n, m) => avaliacoes.filter((a) => AnaliseNotas.momentoDe(a).id === m.id).length));
    escrever("Positivas", por((n) => n.filter((v) => v >= 10).length));
    escrever("Negativas", por((n) => n.filter((v) => v < 10).length));
  },

  // Uma barra por momento.
  mediaPorMomento(id, avaliacoes, seletor) {
    const momentos = seletor.selecionados();
    this.desenhar(id, {
      type: "bar",
      data: {
        labels: momentos.map((m) => m.nome),
        datasets: [{
          data: momentos.map((m) => AnaliseNotas.media([...AnaliseNotas.notasDoMomento(avaliacoes, m.id).values()])),
          backgroundColor: momentos.map((m) => seletor.cor(m)),
          borderRadius: 4,
          maxBarThickness: 56,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, max: 20, grid: { color: this.css("--surface-border") } }, x: { grid: { display: false } } },
      },
      plugins: [this.rotulos],
    });
  },

  // Percentagem de positivas e negativas, uma barra por momento.
  positivasNegativas(id, idLegenda, avaliacoes, seletor) {
    const dados = seletor.selecionados().map((m) => {
      const notas = [...AnaliseNotas.notasDoMomento(avaliacoes, m.id).values()];
      const neg = notas.filter((n) => n < 10).length;
      return { m, total: notas.length, neg, pos: notas.length - neg };
    });
    const pct = (n, d) => (d.total ? Math.round((n / d.total) * 100) : 0);
    const serie = (label, campo, cor) => ({ label, data: dados.map((d) => pct(d[campo], d)), contagens: dados.map((d) => d[campo]), backgroundColor: cor, maxBarThickness: 34 });
    this.desenhar(id, {
      type: "bar",
      data: { labels: dados.map((d) => d.m.nome), datasets: [serie("Positivas", "pos", this.POSITIVA), serie("Negativas", "neg", this.NEGATIVA)] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: true, position: "top", labels: { boxWidth: 10 } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.dataset.contagens[c.dataIndex]} (${c.raw}%)` } },
        },
        scales: {
          x: { stacked: true, min: 0, max: 100, grid: { display: false }, ticks: { callback: (v) => `${v}%` } },
          y: { stacked: true, grid: { display: false } },
        },
      },
    });
    document.getElementById(idLegenda).innerHTML = dados
      .map((d) => `<span>${d.m.nome}: ${d.pos} positivas, ${d.neg} negativas</span>`)
      .join("");
  },

  // Médias por grupo (disciplina, aluno ou turma), uma série por momento.
  // `grupoDe(alunoId, chaveDisciplina)` devolve o nome do grupo.
  porGrupo(id, avaliacoes, seletor, grupoDe, ordenar) {
    const momentos = seletor.selecionados();
    const series = momentos.map((m) => {
      const grupos = new Map();
      AnaliseNotas.notasDoMomento(avaliacoes, m.id).forEach((nota, chave) => {
        const g = grupoDe(...chave.split("|"));
        grupos.set(g, [...(grupos.get(g) || []), nota]);
      });
      return { m, grupos };
    });
    const nomes = [...new Set(series.flatMap((s) => [...s.grupos.keys()]))];
    const ultima = (n) => [...series].reverse().map((s) => s.grupos.get(n)).find(Boolean);
    const labels = ordenar ? ordenar(nomes) : nomes.sort((a, b) => AnaliseNotas.media(ultima(b)) - AnaliseNotas.media(ultima(a)));
    this.desenhar(
      id,
      {
        type: "bar",
        data: {
          labels,
          datasets: series.map((s) => ({
            label: s.m.nome,
            data: labels.map((n) => AnaliseNotas.media(s.grupos.get(n) || [])),
            backgroundColor: seletor.cor(s.m),
            borderRadius: 4,
            maxBarThickness: 18,
          })),
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { right: 28 } },
          plugins: { legend: { display: true, position: "top", labels: { boxWidth: 10 } } },
          scales: { x: { beginAtZero: true, max: 20, grid: { color: this.css("--surface-border") } }, y: { grid: { display: false }, ticks: { autoSkip: false } } },
        },
        plugins: [this.rotulos],
      },
      Math.max(140, 70 + labels.length * (14 + 16 * momentos.length)),
    );
  },

  // Nome das disciplinas a partir da chave, e a ordem da pauta.
  nomesDisciplinas(avaliacoes) {
    const nomes = new Map(avaliacoes.map((a) => [AnaliseNotas.chaveDisciplina(a.disciplina), AnaliseNotas.nomeDisciplina(a.disciplina)]));
    return (alunoId, chave) => nomes.get(chave);
  },
};
