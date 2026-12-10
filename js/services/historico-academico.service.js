// Camada de serviço — histórico académico de anos letivos anteriores, por
// aluno/disciplina (ver db/add_historico_disciplinas.sql). A importação
// é feita via SQL; as notas podem ser corrigidas na ficha do aluno.

const HistoricoAcademicoService = {
  async getByAluno(alunoId) {
    const { data, error } = await window.supabase
      .from("historico_disciplinas")
      .select("*")
      .eq("aluno_id", alunoId)
      .order("ano_letivo", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async update(id, changes) {
    const { data, error } = await window.supabase.from("historico_disciplinas").update(changes).eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("não tens permissão para alterar este histórico");
  },
};
