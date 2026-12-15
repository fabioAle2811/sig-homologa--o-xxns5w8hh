/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0330 — Reparo do campo `perfis` dessincronizado (fornecedores).
 *
 * PROBLEMA (medido em 27/10/2026 sobre 5.640 registros):
 *   • 1.611 registros SEM NENHUM perfil na relation `perfis`
 *     (1.562 deles com tipo_favorecido = 'Cliente')
 *   • 2.241 com tipo_favorecido = 'Cliente' mas isCliente = false e sem o
 *     perfil Cliente na relation
 *   • 462 com isCliente = true mas tipo_favorecido = 'Fornecedor'
 *   • 52 com isFuncionario = true sem o perfil Funcionario
 *
 * CAUSA RAIZ: o hook `fornecedores_perfis_display.js` DERIVA os três booleans
 * A PARTIR de `perfis`. A mig 0324 (24/10) reparou os booleans a partir de
 * `perfis`, mas quando `perfis` nasceu vazio na base herdada, não havia de
 * onde derivar — 1.611 ficaram com os três booleans FALSE, e o próprio hook
 * os mantém assim para sempre. Ou seja: a fonte da verdade é `perfis`, e é ele
 * que precisa ser preenchido.
 *
 * REGRA DE CONVERGÊNCIA (Fábio 27/10): o perfil EXPLÍCITO do cadastro
 * (`tipo_favorecido`) manda; os booleans existentes só completam quando o
 * tipo não decide. Nada de inferência por nome.
 *   1. tipo = 'Cliente'    → perfis += Cliente
 *   2. tipo = 'Fornecedor' → perfis += Fornecedor
 *   3. tipo = 'Ambos'      → perfis += Cliente, Fornecedor
 *   4. isFuncionario=true  → perfis += Funcionario
 *   5. isFornecedor=true   → perfis += Fornecedor (só se o tipo não decidiu)
 *   6. isCliente=true      → perfis += Cliente (só se o tipo não decidiu)
 * O registro que já tem os perfis coerentes NÃO é tocado (só normaliza
 * `perfis_display` e os booleans, que o hook passaria a derivar igual).
 *
 * Idempotente: rodar duas vezes não muda nada na segunda (as condições de
 * escrita comparam conjuntos, não ordem).
 * Escrita por SQL direto (app.db) para não disparar hooks em massa — 5.640
 * registros em loop de hook estouraria o tempo da migração.
 */

migrate(
  (app) => {
    const MIG = '[0330_reparo_fornecedores_perfis]'
    const PERFIL = {
      fornecedor: 'iddoqntk0fg38ka',
      cliente: '86le6djs915soox',
      funcionario: 'sb5ocl0aho8fzno',
    }

    // Nomes oficiais para derivar perfis_display (fonte: tipos_favorecido).
    const nomesPorId = {}
    try {
      const tipos = app.findRecordsByFilter('tipos_favorecido', '1=1', '', 0, 0)
      for (let i = 0; i < tipos.length; i++) {
        nomesPorId[tipos[i].id] = (tipos[i].getString('nome') || '').trim()
      }
    } catch (err) {
      console.log(MIG + ' aviso: não foi possível ler tipos_favorecido: ' + err)
    }

    function parsePerfis(raw) {
      if (!raw) return []
      if (Array.isArray(raw)) return raw.filter((x) => x && typeof x === 'string')
      if (typeof raw === 'string') {
        const t = raw.trim()
        if (t.startsWith('[') && t.endsWith(']')) {
          try {
            const p = JSON.parse(t)
            if (Array.isArray(p)) return p.filter((x) => x && typeof x === 'string')
          } catch (_) {}
        }
        return t ? [t] : []
      }
      return []
    }

    function displayDe(ids) {
      const nomes = []
      for (let i = 0; i < ids.length; i++) {
        const n = nomesPorId[ids[i]]
        if (n) nomes.push(n)
      }
      nomes.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }))
      return nomes.join(', ')
    }

    // ---------- PASSO 1: varredura + decisão (antes) ----------
    const BATCH = 300
    let offset = 0
    let total = 0
    const contagem = {
      semPerfil: 0,
      tipoClienteSemPerfil: 0,
      isClienteSemPerfil: 0,
      funcionarioSemPerfil: 0,
      corrigidos: 0,
      jaCorretos: 0,
      conflitoTipoBoolean: 0,
    }
    const plano = [] // { id, perfis, display, isCliente, isFornecedor, isFuncionario }

    while (true) {
      let lote
      try {
        lote = app.findRecordsByFilter('fornecedores', '1=1', 'id', BATCH, offset)
      } catch (err) {
        console.log(MIG + ' erro de leitura no offset ' + offset + ': ' + err)
        break
      }
      if (!lote || lote.length === 0) break

      for (let i = 0; i < lote.length; i++) {
        const rec = lote[i]
        total++
        const atuais = parsePerfis(rec.get('perfis'))
        const tipo = (rec.getString('tipo_favorecido') || '').trim()
        const isCliente = rec.getBool('isCliente')
        const isFornecedor = rec.getBool('isFornecedor')
        const isFuncionario = rec.getBool('isFuncionario')

        if (atuais.length === 0) contagem.semPerfil++
        if (tipo === 'Cliente' && atuais.indexOf(PERFIL.cliente) === -1)
          contagem.tipoClienteSemPerfil++
        if (isCliente && atuais.indexOf(PERFIL.cliente) === -1) contagem.isClienteSemPerfil++
        if (isFuncionario && atuais.indexOf(PERFIL.funcionario) === -1)
          contagem.funcionarioSemPerfil++
        if (tipo === 'Fornecedor' && isCliente && !isFornecedor) contagem.conflitoTipoBoolean++

        // --- decide o conjunto final
        const finalIds = atuais.slice()
        function add(id) {
          if (id && finalIds.indexOf(id) === -1) finalIds.push(id)
        }

        let tipoDecidiu = false
        if (tipo === 'Cliente') {
          add(PERFIL.cliente)
          tipoDecidiu = true
        } else if (tipo === 'Fornecedor') {
          add(PERFIL.fornecedor)
          tipoDecidiu = true
        } else if (tipo === 'Ambos') {
          add(PERFIL.cliente)
          add(PERFIL.fornecedor)
          tipoDecidiu = true
        }
        if (isFuncionario) add(PERFIL.funcionario)
        if (!tipoDecidiu) {
          if (isFornecedor) add(PERFIL.fornecedor)
          if (isCliente) add(PERFIL.cliente)
        }

        // booleans finais derivados do conjunto (regra do hook)
        const fCli = finalIds.indexOf(PERFIL.cliente) !== -1
        const fForn = finalIds.indexOf(PERFIL.fornecedor) !== -1
        const fFunc = finalIds.indexOf(PERFIL.funcionario) !== -1
        const display = displayDe(finalIds)

        const mudou =
          finalIds.length !== atuais.length ||
          finalIds.some((id) => atuais.indexOf(id) === -1) ||
          fCli !== isCliente ||
          fForn !== isFornecedor ||
          fFunc !== isFuncionario ||
          display !== (rec.getString('perfis_display') || '')

        if (!mudou) {
          contagem.jaCorretos++
          continue
        }
        plano.push({
          id: rec.id,
          perfis: finalIds,
          display: display,
          isCliente: fCli,
          isFornecedor: fForn,
          isFuncionario: fFunc,
        })
      }

      offset += lote.length
      if (lote.length < BATCH) break
    }

    console.log(
      MIG +
        ' ANTES — varridos: ' +
        total +
        ' | sem nenhum perfil: ' +
        contagem.semPerfil +
        ' | tipo=Cliente sem perfil: ' +
        contagem.tipoClienteSemPerfil +
        ' | isCliente sem perfil: ' +
        contagem.isClienteSemPerfil +
        ' | isFuncionario sem perfil: ' +
        contagem.funcionarioSemPerfil +
        ' | já coerentes: ' +
        contagem.jaCorretos +
        ' | a corrigir: ' +
        plano.length,
    )

    // ---------- PASSO 2: escrita por SQL direto ----------
    let escritos = 0
    let erros = 0
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      try {
        app
          .db()
          .newQuery(
            'UPDATE fornecedores SET perfis = {:perfis}, perfis_display = {:display}, isCliente = {:cli}, isFornecedor = {:forn}, isFuncionario = {:func} WHERE id = {:id}',
          )
          .bind({
            perfis: JSON.stringify(p.perfis),
            display: p.display,
            cli: p.isCliente ? 1 : 0,
            forn: p.isFornecedor ? 1 : 0,
            func: p.isFuncionario ? 1 : 0,
            id: p.id,
          })
          .execute()
        escritos++
      } catch (errW) {
        erros++
        if (erros <= 5) console.log(MIG + ' erro ao gravar ' + p.id + ': ' + errW)
      }
    }

    // ---------- PASSO 3: conferência (depois) ----------
    let semPerfilDepois = 0
    let tipoClienteSemPerfilDepois = 0
    let varridosDepois = 0
    offset = 0
    while (true) {
      let lote2
      try {
        lote2 = app.findRecordsByFilter('fornecedores', '1=1', 'id', BATCH, offset)
      } catch (_) {
        break
      }
      if (!lote2 || lote2.length === 0) break
      for (let j = 0; j < lote2.length; j++) {
        varridosDepois++
        const r2 = lote2[j]
        const ids2 = parsePerfis(r2.get('perfis'))
        if (ids2.length === 0) semPerfilDepois++
        if (
          (r2.getString('tipo_favorecido') || '').trim() === 'Cliente' &&
          ids2.indexOf(PERFIL.cliente) === -1
        )
          tipoClienteSemPerfilDepois++
      }
      offset += lote2.length
      if (lote2.length < BATCH) break
    }

    console.log(
      MIG +
        ' DEPOIS — varridos: ' +
        varridosDepois +
        ' | sem nenhum perfil: ' +
        semPerfilDepois +
        ' (era ' +
        contagem.semPerfil +
        ') | tipo=Cliente sem perfil: ' +
        tipoClienteSemPerfilDepois +
        ' (era ' +
        contagem.tipoClienteSemPerfil +
        ') | escritos: ' +
        escritos +
        ' | erros: ' +
        erros,
    )
    console.log(
      MIG +
        ' RESUMO PT-BR: ' +
        escritos +
        ' cadastro(s) sincronizado(s). Sem perfil: ' +
        contagem.semPerfil +
        ' → ' +
        semPerfilDepois +
        '. Tipo Cliente sem perfil Cliente: ' +
        contagem.tipoClienteSemPerfil +
        ' → ' +
        tipoClienteSemPerfilDepois +
        '.',
    )
  },
  (app) => {
    // Rollback: o reparo só adicionou perfis coerentes com o tipo já gravado.
    // Reverter exigiria saber quais ids foram acrescentados por esta migração;
    // como a regra é convergente (qualquer estado anterior era inconsistente),
    // o down é no-op deliberado.
  },
)
