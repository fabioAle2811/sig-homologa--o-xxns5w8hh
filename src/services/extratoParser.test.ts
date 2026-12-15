import { describe, it, expect } from 'vitest'
import { parseExtratoFile, normalizeDescricao, computeExtratoHash } from './extratoParser'

function makeMockFile(content: string, name: string): File {
  return {
    name,
    text: async () => content,
    arrayBuffer: async () => new TextEncoder().encode(content).buffer,
  } as unknown as File
}

describe('extratoParser - OFX SGML and XML parsing', () => {
  it('parses Sicredi/Santander SGML OFX 1.x with timezone suffix, negative TRNAMT and MEMO only', async () => {
    const tzGmt = String.fromCharCode(91) + '-3:GMT' + String.fromCharCode(93)
    const tzBr = String.fromCharCode(91) + '-3:BR' + String.fromCharCode(93)
    const ofxSgml = [
      'OFXHEADER:100',
      'DATA:OFXSGML',
      'VERSION:102',
      'SECURITY:NONE',
      'ENCODING:USASCII',
      'CHARSET:1252',
      'COMPRESSION:NONE',
      'OLDFILEUID:NONE',
      'NEWFILEUID:NONE',
      '',
      '<OFX>',
      '<SIGNONMSGSRSV1>',
      '<SONRS>',
      '<STATUS>',
      '<CODE>0',
      '<SEVERITY>INFO',
      '</STATUS>',
      `<DTSERVER>20261001000000${tzGmt}`,
      '<LANGUAGE>POR',
      '</SONRS>',
      '</SIGNONMSGSRSV1>',
      '<BANKMSGSRSV1>',
      '<STMTTRNRS>',
      '<TRNUID>1001',
      '<STATUS>',
      '<CODE>0',
      '<SEVERITY>INFO',
      '</STATUS>',
      '<STMTRS>',
      '<CURDEF>BRL',
      '<BANKACCTFROM>',
      '<BANKID>748',
      '<ACCTID>12345',
      '<ACCTTYPE>CHECKING',
      '</BANKACCTFROM>',
      '<BANKTRANLIST>',
      `<DTSTART>20261001000000${tzGmt}`,
      `<DTEND>20261031000000${tzGmt}`,
      '<STMTTRN>',
      '<TRNTYPE>OTHER',
      `<DTPOSTED>20261001000000${tzGmt}`,
      '<TRNAMT>-3434.73',
      '<FITID>20261001001',
      '<MEMO>PAGTO ELETRON COBRANCA SICREDI',
      '</STMTTRN>',
      '<STMTTRN>',
      '<TRNTYPE>DEBIT',
      `<DTPOSTED>20261005123045${tzBr}`,
      '<TRNAMT>-150,50',
      '<FITID>20261005002',
      '<MEMO>PIX ENVIADO FORNECEDOR',
      '</STMTTRN>',
      '<STMTTRN>',
      '<TRNTYPE>CREDIT',
      '<DTPOSTED>20261010',
      '<TRNAMT>1250.00',
      '<FITID>20261010003',
      '<MEMO>RECEBIMENTO CLIENTE',
      '</STMTTRN>',
      '</BANKTRANLIST>',
      '<LEDGERBAL>',
      '<BALAMT>5000.00',
      `<DTASOF>20261031000000${tzGmt}`,
      '</LEDGERBAL>',
      '</STMTRS>',
      '</STMTTRNRS>',
      '</BANKMSGSRSV1>',
      '</OFX>',
    ].join('\n')

    const file = makeMockFile(ofxSgml, 'extrato_sicredi.ofx')
    const result = await parseExtratoFile(file)

    expect(result.origem).toBe('OFX')
    expect(result.errors).toHaveLength(0)
    expect(result.movements).toHaveLength(3)

    // Movimento 1: negativo, data com sufixo GMT, apenas MEMO
    expect(result.movements[0]).toEqual({
      data: '2026-10-01',
      valor: -3434.73,
      tipo: 'Debito',
      descricao: 'PAGTO ELETRON COBRANCA SICREDI',
      num_documento: '20261001001',
    })

    // Movimento 2: negativo com vírgula decimal (-150,50), fuso -3:BR
    expect(result.movements[1]).toEqual({
      data: '2026-10-05',
      valor: -150.5,
      tipo: 'Debito',
      descricao: 'PIX ENVIADO FORNECEDOR',
      num_documento: '20261005002',
    })

    // Movimento 3: data de 8 dígitos (YYYYMMDD), crédito positivo
    expect(result.movements[2]).toEqual({
      data: '2026-10-10',
      valor: 1250,
      tipo: 'Credito',
      descricao: 'RECEBIMENTO CLIENTE',
      num_documento: '20261010003',
    })
  })

  it('prefers NAME over MEMO if NAME is present, but falls back to MEMO when NAME is absent', async () => {
    const tzEst = String.fromCharCode(91) + '-3:EST' + String.fromCharCode(93)
    const ofxContent = [
      'OFXHEADER:100',
      'DATA:OFXSGML',
      'VERSION:102',
      '<OFX>',
      '<BANKTRANLIST>',
      '<STMTTRN>',
      '<TRNTYPE>DEBIT',
      `<DTPOSTED>20260515120000${tzEst}`,
      '<TRNAMT>-200.00',
      '<FITID>DOC1',
      '<NAME>FORNECEDOR ALIMENTOS SA',
      '<MEMO>REF NOTA 123',
      '</STMTTRN>',
      '<STMTTRN>',
      '<TRNTYPE>DEBIT',
      '<DTPOSTED>20260516',
      '<TRNAMT>-50.00',
      '<FITID>DOC2',
      '<MEMO>TARIFA BANCARIA',
      '</STMTTRN>',
      '</BANKTRANLIST>',
      '</OFX>',
    ].join('\n')

    const file = makeMockFile(ofxContent, 'teste_nomes.ofx')
    const result = await parseExtratoFile(file)

    expect(result.movements).toHaveLength(2)
    expect(result.movements[0].descricao).toBe('FORNECEDOR ALIMENTOS SA')
    expect(result.movements[1].descricao).toBe('TARIFA BANCARIA')
  })

  it('handles XML OFX 3.x using MEMO fallback when NAME tag is absent', async () => {
    const xmlOfx = `<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20260720</DTPOSTED>
            <TRNAMT>-85.50</TRNAMT>
            <FITID>XMLDOC01</FITID>
            <MEMO>DEBITO AUTOMATICO ENEL</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`

    const file = makeMockFile(xmlOfx, 'extrato_xml.ofx')
    const result = await parseExtratoFile(file)

    expect(result.origem).toBe('OFX')
    expect(result.errors).toHaveLength(0)
    expect(result.movements).toHaveLength(1)
    expect(result.movements[0]).toEqual({
      data: '2026-07-20',
      valor: -85.5,
      tipo: 'Debito',
      descricao: 'DEBITO AUTOMATICO ENEL',
      num_documento: 'XMLDOC01',
    })
  })

  it('returns errors when movements have missing or unparseable date/amount', async () => {
    const tzGmt = String.fromCharCode(91) + '-3:GMT' + String.fromCharCode(93)
    const brokenOfx = [
      'OFXHEADER:100',
      'DATA:OFXSGML',
      'VERSION:102',
      '<OFX>',
      '<BANKTRANLIST>',
      '<STMTTRN>',
      '<TRNTYPE>OTHER',
      '<DTPOSTED>DATA_INVALIDA',
      '<TRNAMT>100.00',
      '<FITID>ERR01',
      '<MEMO>TESTE DATA RUIM',
      '</STMTTRN>',
      '<STMTTRN>',
      '<TRNTYPE>OTHER',
      `<DTPOSTED>20261001000000${tzGmt}`,
      '<TRNAMT>VALOR_INVALIDO',
      '<FITID>ERR02',
      '<MEMO>TESTE VALOR RUIM',
      '</STMTTRN>',
      '</BANKTRANLIST>',
      '</OFX>',
    ].join('\n')

    const file = makeMockFile(brokenOfx, 'quebrado.ofx')
    const result = await parseExtratoFile(file)

    expect(result.movements).toHaveLength(0)
    expect(result.errors).toHaveLength(2)
    expect(result.errors[0].reason).toBe('data ou valor ausentes')
    expect(result.errors[1].reason).toBe('data ou valor ausentes')
  })

  it('returns zero movements and empty errors when file has no STMTTRN transactions at all', async () => {
    const emptyOfx = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX>
<BANKTRANLIST>
</BANKTRANLIST>
</OFX>`

    const file = makeMockFile(emptyOfx, 'vazio.ofx')
    const result = await parseExtratoFile(file)

    expect(result.origem).toBe('OFX')
    expect(result.movements).toHaveLength(0)
    expect(result.errors).toHaveLength(0)
  })

  describe('Dedupe robusto (normalizeDescricao & computeExtratoHash)', () => {
    it('normalizes descriptions with diacritics, case, and redundant whitespaces', () => {
      expect(normalizeDescricao('Iof Adicional - Automatico PERIODO: 01/09 A 30/09/26')).toBe(
        'IOF ADICIONAL - AUTOMATICO PERIODO: 01/09 A 30/09/26',
      )
      expect(normalizeDescricao('IOF ADICIONAL - AUTOMÁTICO PERÍODO:   01/09 A 30/09/26')).toBe(
        'IOF ADICIONAL - AUTOMATICO PERIODO: 01/09 A 30/09/26',
      )
      expect(normalizeDescricao('   pagamento   de   boleto  outros bancos   f360  ')).toBe(
        'PAGAMENTO DE BOLETO OUTROS BANCOS F360',
      )
    })

    it('generates identical hash for OFX vs F360 despite value sign and description case', () => {
      // OFX: valor negativo (-186.72), descrição em maiúsculas
      const hashOfx = computeExtratoHash(
        'conta_spazio_1',
        '2026-10-01',
        -186.72,
        'Debito',
        'IOF ADICIONAL - AUTOMATICO PERIODO: 01/09 A 30/09/26',
        '',
      )

      // F360: valor positivo (+186.72), descrição capitalizada
      const hashF360 = computeExtratoHash(
        'conta_spazio_1',
        '2026-10-01',
        186.72,
        'Debito',
        'Iof Adicional - Automatico PERIODO: 01/09 A 30/09/26',
        '',
      )

      expect(hashOfx).toBe(hashF360)
    })

    it('prevents false collisions between credit and debit of same value on same day', () => {
      const hashDebito = computeExtratoHash(
        'conta_spazio_1',
        '2026-10-01',
        -100.0,
        'Debito',
        'PIX TRANSFERENCIA',
      )
      const hashCredito = computeExtratoHash(
        'conta_spazio_1',
        '2026-10-01',
        100.0,
        'Credito',
        'PIX TRANSFERENCIA',
      )
      expect(hashDebito).not.toBe(hashCredito)
    })
  })
})
