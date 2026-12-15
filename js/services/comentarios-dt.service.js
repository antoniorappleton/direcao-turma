// Camada de serviço — comentário do DT por aluno e por momento (intercalar /
// final de cada período). Ver db/add_comentarios_dt.sql.

const ComentariosDTService = {
  async getByTurma(turmaId) {
    const { data, error } = await window.supabase
      .from("comentarios_dt")
      .select("*")
      .eq("turma_id", turmaId);
    if (error) throw error;
    return data || [];
  },

  // Um comentário por aluno e momento: grava por cima do que houver.
  // Texto vazio apaga o comentário.
  async guardar({ aluno_id, turma_id, periodo, tipo, texto, autor_id }) {
    const limpo = (texto || "").trim();
    if (!limpo) {
      const { error } = await window.supabase
        .from("comentarios_dt")
        .delete()
        .eq("aluno_id", aluno_id)
        .eq("periodo", periodo)
        .eq("tipo", tipo);
      if (error) throw error;
      return null;
    }
    const { data, error } = await window.supabase
      .from("comentarios_dt")
      .upsert(
        [{ aluno_id, turma_id, periodo, tipo, texto: limpo, autor_id: autor_id || null, atualizado_em: new Date().toISOString() }],
        { onConflict: "aluno_id,periodo,tipo" },
      )
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
