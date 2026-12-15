-- Comentário do Diretor de Turma, por aluno e por momento de avaliação
-- (1.º P Intercalar, 1.º P Final, 2.º P Intercalar, 2.º P Final, 3.º P Final),
-- independente de qualquer disciplina. Escrito na secção "Comentários do DT"
-- de turma.html e impresso no "Relatório de Avaliação" (PDF) desse momento,
-- antes das assinaturas.
--
-- Fica numa tabela própria, e não em `avaliacoes` com uma disciplina
-- fictícia, para não entrar nas médias, gráficos, pautas e Conselho de Turma.
--
-- Permissões:
--   - ler: quem tem acesso às avaliações da turma
--     (is_current_user_professor_da_turma), para que o PDF saia completo
--     seja qual for o professor que o gera;
--   - escrever/apagar: só o(s) DT da turma ou admin
--     (is_current_user_dt_da_turma).
--
-- Aditivo: só cria uma tabela nova. Seguro re-correr.
-- Execute no SQL Editor do Supabase, depois de db/add_avaliacoes.sql,
-- db/add_dt_acesso_avaliacoes.sql e db/add_turma_diretores.sql.

BEGIN;

CREATE TABLE IF NOT EXISTS comentarios_dt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aluno_id uuid NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  turma_id uuid NOT NULL REFERENCES turmas(id) ON DELETE CASCADE,
  periodo smallint NOT NULL CHECK (periodo IN (1, 2, 3)),
  tipo text NOT NULL CHECK (tipo IN ('intercalar', 'final')),
  texto text NOT NULL,
  autor_id uuid REFERENCES professores(id) ON DELETE SET NULL,
  criado_em timestamptz DEFAULT now(),
  atualizado_em timestamptz DEFAULT now(),
  CONSTRAINT comentarios_dt_sem_intercalar_3p CHECK (NOT (periodo = 3 AND tipo = 'intercalar')),
  CONSTRAINT comentarios_dt_um_por_momento UNIQUE (aluno_id, periodo, tipo)
);

CREATE INDEX IF NOT EXISTS idx_comentarios_dt_turma ON comentarios_dt(turma_id);

ALTER TABLE comentarios_dt ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comentarios_dt_select ON comentarios_dt;
CREATE POLICY comentarios_dt_select ON comentarios_dt
  FOR SELECT TO authenticated
  USING (public.is_current_user_professor_da_turma(turma_id));

DROP POLICY IF EXISTS comentarios_dt_insert ON comentarios_dt;
CREATE POLICY comentarios_dt_insert ON comentarios_dt
  FOR INSERT TO authenticated
  WITH CHECK (public.is_current_user_dt_da_turma(turma_id));

DROP POLICY IF EXISTS comentarios_dt_update ON comentarios_dt;
CREATE POLICY comentarios_dt_update ON comentarios_dt
  FOR UPDATE TO authenticated
  USING (public.is_current_user_dt_da_turma(turma_id))
  WITH CHECK (public.is_current_user_dt_da_turma(turma_id));

DROP POLICY IF EXISTS comentarios_dt_delete ON comentarios_dt;
CREATE POLICY comentarios_dt_delete ON comentarios_dt
  FOR DELETE TO authenticated
  USING (public.is_current_user_dt_da_turma(turma_id));

COMMIT;
