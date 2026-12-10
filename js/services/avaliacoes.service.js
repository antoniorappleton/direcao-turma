// Camada de serviço — avaliações dos alunos por disciplina/período (ver
// db/add_avaliacoes.sql). Toda a agregação (médias, contagens, agrupamento
// por período/disciplina/aluno) é feita no cliente sobre os dados já
// carregados — não há necessidade de SQL de agregação para o volume
// esperado por turma/ano.

const AvaliacoesService = {
  async getByTurma(turmaId) {
    const { data, error } = await window.supabase
      .from("avaliacoes")
      .select("*, alunos(nome)")
      .eq("turma_id", turmaId)
      .order("data", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  // Várias turmas de uma vez (painel "Turmas que leciono" → Avaliações) — a
  // RLS (ver db/add_avaliacoes.sql) já filtra por turma lecionada, por isso
  // basta pedir todas as turma_id de uma vez em vez de uma chamada por turma.
  async getByTurmas(turmaIds) {
    if (!turmaIds.length) return [];
    const { data, error } = await window.supabase
      .from("avaliacoes")
      .select("*, alunos(nome)")
      .in("turma_id", turmaIds)
      .order("data", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  // Todas as avaliações destes alunos, em páginas: o Supabase devolve no
  // máximo 1000 linhas por pedido, e cortaria notas sem dar erro.
  async getByAlunos(alunoIds) {
    const PAGINA = 1000;
    const LOTE = 100; // evita URLs demasiado longos no filtro .in()
    const todas = [];
    for (let i = 0; i < alunoIds.length; i += LOTE) {
      for (let inicio = 0; ; inicio += PAGINA) {
        const { data, error } = await window.supabase
          .from("avaliacoes")
          .select("*")
          .in("aluno_id", alunoIds.slice(i, i + LOTE))
          .order("id")
          .range(inicio, inicio + PAGINA - 1);
        if (error) throw error;
        todas.push(...(data || []));
        if (!data || data.length < PAGINA) break;
      }
    }
    return todas;
  },

  async getByAluno(alunoId) {
    const { data, error } = await window.supabase
      .from("avaliacoes")
      .select("*")
      .eq("aluno_id", alunoId)
      .order("data", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  // Junta o plano curricular da turma (db/add_disciplinas.sql, quando
  // existir) com as disciplinas já usadas em avaliações registadas — assim
  // uma disciplina escrita à mão que não esteja no catálogo continua a
  // aparecer nas sugestões seguintes.
  async getDisciplinasDaTurma(turmaId) {
    const [catalogo, usadas] = await Promise.all([
      // db/add_disciplinas.sql é opcional — se ainda não tiver corrido
      // nesta base de dados, a tabela não existe; não deve impedir o resto
      // de funcionar, só perde-se a pré-sugestão do plano curricular.
      window.supabase.from("turma_disciplinas").select("disciplinas(nome)").eq("turma_id", turmaId).then(
        (res) => res,
        (err) => ({ data: [], error: err }),
      ),
      window.supabase.from("avaliacoes").select("disciplina").eq("turma_id", turmaId),
    ]);
    if (catalogo.error) console.warn("Catálogo de disciplinas indisponível (ver db/add_disciplinas.sql)", catalogo.error);
    if (usadas.error) throw usadas.error;
    const disciplinas = new Set([
      ...(catalogo.data || []).map((td) => td.disciplinas?.nome).filter(Boolean),
      ...(usadas.data || []).map((a) => a.disciplina).filter(Boolean),
    ]);
    return Array.from(disciplinas).sort((a, b) => a.localeCompare(b, "pt"));
  },

  async create(avaliacao) {
    const { data, error } = await window.supabase
      .from("avaliacoes")
      .insert([avaliacao])
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Registo em lote — uma avaliação por aluno, campos comuns partilhados
  // (disciplina/período/data/tipo/designação/escala/peso/observação), usado
  // pelo formulário de "Registar avaliação" para toda a turma de uma vez.
  async createMany(avaliacoesArray) {
    const { data, error } = await window.supabase.from("avaliacoes").insert(avaliacoesArray).select();
    if (error) throw error;
    return data || [];
  },

  async update(id, changes) {
    const { data, error } = await window.supabase.from("avaliacoes").update(changes).eq("id", id).select("id");
    if (error) throw error;
    // Sem permissão ou já apagada, o Supabase não dá erro: só não muda nada.
    if (!data?.length) throw new Error("a nota já não existe ou não tens permissão para a alterar");
  },

  async delete(id) {
    const { data, error } = await window.supabase.from("avaliacoes").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("a nota já não existe ou não tens permissão para a apagar");
  },
};
