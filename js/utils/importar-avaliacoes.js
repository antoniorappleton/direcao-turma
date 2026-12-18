// Leitura de folhas de notas (Excel ou colado) — puro, sem Supabase nem DOM.
// A interface está em js/components/importar-notas.js.
//
// Reconhece sozinho, em todas as folhas do ficheiro:
//   A) "Português – Saber Ser | Português – Saber Fazer | ..."  (numa linha)
//   B) linha com o nome da disciplina + linha "Saber Ser | Saber Fazer | ..."
//   C) só "Saber Ser | Saber Fazer | ..." repetido, sem dizer a disciplina
//      (sugere a ordem habitual e pede confirmação)
//   D) "Aluno | Português | Inglês | ..." só com a nota final
// Coluna "Turma" é opcional, e folhas sem notas são ignoradas.

const ImportarAvaliacoes = {
  CAMPOS: {
    "saber ser": "saber_ser",
    "saber fazer": "saber_fazer",
    "saber saber": "saber_saber",
    "nota final": "nota",
    nota: "nota",
    classificacao: "nota",
    comentario: "observacao",
    observacao: "observacao",
    observacoes: "observacao",
  },
  NUMERICOS: ["nota", "saber_ser", "saber_fazer", "saber_saber"],
  // Colunas de uma pauta simples (formato D) que não são disciplinas.
  NAO_DISCIPLINAS: /^(media|media final|total|soma|faltas?|falta|ano|turma|email|e mail|processo|n processo|data|obs|observacoes?|comentarios?|nivel|negativas|positivas|situacao|resultado|ranking|posicao)$/,

  // Texto copiado do Excel (TSV). Respeita aspas: um comentário com
  // parágrafos vem entre aspas e não pode partir a linha ao meio.
  lerColado(texto) {
    const linhas = [];
    let linha = [];
    let celula = "";
    let aspas = false;
    const t = String(texto ?? "").replace(/\r\n?/g, "\n");
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (aspas) {
        if (c === '"' && t[i + 1] === '"') { celula += '"'; i++; }
        else if (c === '"') aspas = false;
        else celula += c;
      } else if (c === '"' && celula === "") aspas = true;
      else if (c === "\t") { linha.push(celula); celula = ""; }
      else if (c === "\n") { linha.push(celula); linhas.push(linha); linha = []; celula = ""; }
      else celula += c;
    }
    linha.push(celula);
    linhas.push(linha);
    return linhas.filter((l) => l.some((x) => x.trim() !== ""));
  },

  texto(valor) {
    return String(valor ?? "").replace(/\s+/g, " ").trim();
  },
  // Aceita vírgula ou ponto. null = vazio; NaN = preenchido mas não é número.
  numero(valor) {
    if (typeof valor === "number") return valor;
    const t = this.texto(valor).replace(",", ".");
    if (!t || t === "-" || t === "—") return null;
    return Number(t);
  },

  // "Português – Saber Ser" -> { disciplina: "Português", campo: "saber_ser" }
  lerCabecalho(celula) {
    const t = this.texto(celula);
    const campo = this.CAMPOS[AnaliseNotas.normalizar(t)];
    if (campo) return { disciplina: null, campo };
    const m = t.match(/^(.+?)\s*[–—:|-]\s*([^–—:|-]+)$/);
    const campoComposto = m && this.CAMPOS[AnaliseNotas.normalizar(m[2])];
    return campoComposto ? { disciplina: m[1].trim(), campo: campoComposto } : null;
  },

  // Uma folha -> { nome, colunas, alunos } ou { nome, motivo } se não servir.
  interpretarFolha(nome, linhas) {
    const limite = Math.min(linhas.length, 15);
    let iCab = -1;
    let simples = false;
    for (let i = 0; i < limite && iCab < 0; i++) {
      if ((linhas[i] || []).some((c) => ["nota", "saber_ser"].includes(this.lerCabecalho(c)?.campo))) iCab = i;
    }
    for (let i = 0; i < limite && iCab < 0; i++) {
      if ((linhas[i] || []).filter((c) => AnaliseNotas.disciplinaConhecida(c)).length >= 2) { iCab = i; simples = true; }
    }
    if (iCab < 0) return { nome, motivo: "não tem notas" };

    const cab = linhas[iCab];
    const acima = linhas[iCab - 1] || [];
    const norm = cab.map((c) => AnaliseNotas.normalizar(c));
    // "N.º", "Nº aluno", "Número interno"… — não é a coluna do nome.
    const colNumero = norm.findIndex((c) => /^(n|no|num|numero|n o)( de)?( aluno| interno| processo| matricula)?$/.test(c));
    const colTurma = norm.findIndex((c) => c === "turma");
    let colAluno = norm.findIndex((c, j) => j !== colNumero && /\bnome\b/.test(c));
    if (colAluno < 0) colAluno = norm.findIndex((c, j) => j !== colNumero && /\baluno/.test(c));
    if (colAluno < 0) colAluno = colNumero === 0 ? 1 : 0;

    const colunas = [];
    for (let j = 0; j < cab.length; j++) {
      if ([colAluno, colTurma, colNumero].includes(j)) continue;
      if (simples) {
        const t = this.texto(cab[j]);
        if (!t || this.NAO_DISCIPLINAS.test(norm[j])) continue;
        // Só conta se tiver pelo menos uma nota (evita colunas de texto).
        const temNotas = linhas.slice(iCab + 1).some((l) => Number.isFinite(this.numero(l[j])));
        if (temNotas) colunas.push({ disciplina: t, campos: { nota: j }, inicio: j });
        continue;
      }
      const h = this.lerCabecalho(cab[j]);
      if (!h) continue;
      const atual = colunas[colunas.length - 1];
      const mesma = atual && !(h.campo in atual.campos) && (h.disciplina ?? null) === atual.disciplina && h.campo !== "saber_ser";
      if (mesma) atual.campos[h.campo] = j;
      else colunas.push({ disciplina: h.disciplina, campos: { [h.campo]: j }, inicio: j });
    }
    // Formato B: o nome da disciplina está algures na linha de cima do bloco.
    colunas.forEach((c, i) => {
      if (c.disciplina || iCab === 0) return;
      const fim = colunas[i + 1]?.inicio ?? cab.length;
      const nomeAcima = acima.slice(c.inicio, fim).map((x) => this.texto(x)).find((x) => x && !/^disciplina:?$/i.test(x));
      if (nomeAcima) c.disciplina = nomeAcima.replace(/^disciplina:\s*/i, "");
    });
    const uteis = colunas.filter((c) => this.NUMERICOS.some((f) => f in c.campos));
    if (!uteis.length) return { nome, motivo: "não tem notas" };
    const semNome = uteis.every((c) => !c.disciplina);
    uteis.forEach((c, i) => {
      c.chave = c.disciplina ? `d:${AnaliseNotas.chaveDisciplina(c.disciplina)}` : `b:${i}`;
      c.bloco = i + 1;
      // Formato C: sugere a ordem da pauta do colégio quando bate certo.
      if (!c.disciplina && semNome && uteis.length === AnaliseNotas.DISCIPLINAS.length) {
        c.sugestao = AnaliseNotas.DISCIPLINAS[i].nome;
      }
    });

    const alunos = [];
    linhas.slice(iCab + 1).forEach((l) => {
      const celula = this.texto(l[colAluno]);
      if (!celula) return;
      const m = celula.match(/^(\d+)\s*[-–—.]?\s*(.+)$/);
      const numero = m ? m[1] : colNumero >= 0 ? this.texto(l[colNumero]) : "";
      alunos.push({
        texto: celula,
        numero,
        nome: m ? m[2].trim() : celula,
        turma: colTurma >= 0 ? this.texto(l[colTurma]) : "",
        linha: l,
      });
    });
    return alunos.length ? { nome, colunas: uteis, alunos } : { nome, motivo: "não tem alunos" };
  },

  // Número interno primeiro (confirmado pelo 1.º nome), depois nome
  // completo, depois nome parcial se só servir a um aluno.
  encontrarAluno(alunos, ref) {
    const n = (x) => AnaliseNotas.normalizar(x);
    const palavras = n(ref.nome).split(" ").filter(Boolean);
    if (ref.numero) {
      const a = alunos.find((x) => this.texto(x.numero_interno) === ref.numero);
      if (a && (!palavras.length || n(a.nome).split(" ")[0] === palavras[0])) return a;
    }
    const exato = alunos.filter((a) => n(a.nome) === palavras.join(" "));
    if (exato.length) return exato.length === 1 ? exato[0] : null;
    if (palavras.length < 2) return null;
    const parcial = alunos.filter((a) => {
      const doAluno = n(a.nome).split(" ");
      return doAluno[0] === palavras[0] && palavras.every((p) => doAluno.includes(p));
    });
    return parcial.length === 1 ? parcial[0] : null;
  },

  // Folhas lidas -> notas prontas a rever, com o que muda face à base de dados.
  // `disciplinas`: Map chave da coluna -> nome escolhido ("" = ignorar).
  // `associacoes`: Map texto do ficheiro -> id do aluno, escolhido à mão
  // para quem não foi reconhecido ("" = ignorar essa linha).
  construir({ folhas, disciplinas, alunos, turmas = [], periodo, tipo, data, criadoPor, existentes, associacoes = new Map() }) {
    const registos = new Map();
    const naoEncontrados = [];
    const avisos = [];
    const turmaDe = (id) => turmas.find((t) => t.id === id);

    folhas.forEach((folha) => {
      folha.alunos.forEach((ref) => {
        const escolhido = associacoes.get(ref.texto);
        const aluno = escolhido === undefined ? this.encontrarAluno(alunos, ref) : alunos.find((a) => a.id === escolhido) || null;
        if (!aluno) {
          if (escolhido !== "" && !naoEncontrados.includes(ref.texto)) naoEncontrados.push(ref.texto);
          return;
        }
        const turmaFicheiro = ref.turma || folha.nome;
        const real = turmaDe(aluno.turma_id);
        const tf = AnaliseNotas.normalizar(turmaFicheiro).replace(/ /g, "");
        // Só compara se o ficheiro falar mesmo de uma turma ("10.º A1").
        if (real && /^\d{1,2}[a-z]?[a-z]\d?$/.test(tf) && !tf.endsWith(AnaliseNotas.normalizar(real.nome).replace(/ /g, ""))) {
          avisos.push({ tipo: "info", texto: `${aluno.nome}: o ficheiro diz ${turmaFicheiro}, mas está na turma ${real.nome}. A nota fica na ${real.nome}.` });
        }

        folha.colunas.forEach((col) => {
          const escolhida = disciplinas.get(col.chave);
          if (!escolhida) return;
          const valores = { nota: null, saber_ser: null, saber_fazer: null, saber_saber: null, observacao: null };
          Object.entries(col.campos).forEach(([campo, j]) => {
            const bruto = ref.linha[j];
            if (campo === "observacao") {
              valores.observacao = String(bruto ?? "").trim() || null;
              return;
            }
            const num = this.numero(bruto);
            if (num === null) return;
            if (!Number.isFinite(num) || num < 0 || num > 20) {
              avisos.push({ tipo: "erro", texto: `${aluno.nome}, ${escolhida}: "${this.texto(bruto)}" não é uma nota entre 0 e 20 e foi ignorada.` });
              return;
            }
            valores[campo] = Math.round(num * 100) / 100;
          });
          if (Object.values(valores).every((v) => v === null)) return;

          const chaveDisc = AnaliseNotas.chaveDisciplina(escolhida);
          const id = `${aluno.id}|${chaveDisc}`;
          const anterior = registos.get(id);
          if (anterior && Object.keys(valores).some((c) => this.mudou(valores[c], anterior.valores[c]) && anterior.valores[c] !== null)) {
            avisos.push({ tipo: "erro", texto: `${aluno.nome}, ${escolhida}: aparece duas vezes no ficheiro com valores diferentes. Fica a última.` });
          }
          // Mesmo nome que já está na base de dados ("REDES"), se existir.
          const doAluno = existentes.filter((e) => e.aluno_id === aluno.id && AnaliseNotas.chaveDisciplina(e.disciplina) === chaveDisc);
          const existente = doAluno.find((e) => Number(e.periodo) === Number(periodo) && e.tipo === tipo);
          const nomeBD = existente?.disciplina ?? doAluno[0]?.disciplina ??
            existentes.find((e) => AnaliseNotas.chaveDisciplina(e.disciplina) === chaveDisc)?.disciplina;
          const mudancas = existente ? Object.keys(valores).filter((c) => this.mudou(valores[c], existente[c])) : [];
          registos.set(id, {
            id,
            aluno,
            chaveDisc,
            disciplina: nomeBD ?? AnaliseNotas.nomeDisciplina(escolhida),
            valores,
            existente,
            origem: { linha: ref.linha, campos: col.campos }, // células do ficheiro
            estado: !existente ? "nova" : mudancas.length ? "muda" : "igual",
            linha: {
              aluno_id: aluno.id,
              turma_id: aluno.turma_id,
              disciplina: nomeBD ?? AnaliseNotas.nomeDisciplina(escolhida),
              periodo: Number(periodo),
              tipo,
              titulo: tipo === "final" ? `Avaliação Final do ${periodo}.º Período` : "Avaliação Intercalar",
              data,
              escala: "0-20",
              criado_por: criadoPor || null,
              ...valores,
            },
            // Em branco no ficheiro nunca apaga o que já estava gravado.
            alteracoes: Object.fromEntries(mudancas.map((c) => [c, valores[c]])),
          });
        });
      });
    });
    return { registos: [...registos.values()], naoEncontrados, avisos };
  },

  // O valor novo é diferente do gravado? (vazio não conta como mudança)
  mudou(novo, antigo) {
    if (novo === null || novo === undefined) return false;
    if (typeof novo === "number") return antigo === null || antigo === undefined || Math.abs(novo - Number(antigo)) > 0.006;
    return this.texto(novo) !== this.texto(antigo);
  },

  // Pistas no nome do ficheiro: "Avaliações 1P Final.xlsx" -> 1.º P, final.
  adivinhar(nomeFicheiro) {
    const t = AnaliseNotas.normalizar(nomeFicheiro);
    const p = t.match(/\b([123])\s?o?\s?(?:p\b|per|pint|pfin)/);
    return {
      periodo: p ? Number(p[1]) : null,
      tipo: /interc/.test(t) ? "intercalar" : /final/.test(t) ? "final" : null,
    };
  },
};
