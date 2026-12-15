/**
 * Lista estática de bancos brasileiros (código COMPE / Número-Código do BACEN)
 * para busca no cadastro de favorecidos. Fonte: Relação de Participantes do STR
 * do Banco Central do Brasil. Nomes de exibição curtos e conhecidos; não é
 * substituto da lista oficial para integrações (CNAB/TED).
 */

export interface Banco {
  codigo: string
  nome: string
}

/** Normaliza texto para busca: sem acentos, minúsculo, colapsa espaços. */
export function normalizarTextoBanco(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/** Extrai só os dígitos do código digitado ("1", "237", "001"). */
function normalizarCodigoBanco(value: string): string {
  return (value || '').replace(/\D/g, '')
}

/**
 * Lista dos bancos mais comuns no dia a dia do financeiro (código COMPE).
 * Códigos conferidos com a Relação de Participantes do STR do BACEN.
 */
export const BANCOS_BRASIL: Banco[] = [
  { codigo: '001', nome: 'Banco do Brasil' },
  { codigo: '003', nome: 'Banco da Amazônia' },
  { codigo: '004', nome: 'Banco do Nordeste (BNB)' },
  { codigo: '007', nome: 'BNDES' },
  { codigo: '010', nome: 'Citibank' },
  { codigo: '012', nome: 'Banco Inbursa' },
  { codigo: '021', nome: 'Banestes' },
  { codigo: '025', nome: 'Banco Alfa' },
  { codigo: '033', nome: 'Santander' },
  { codigo: '036', nome: 'Bradesco BBI' },
  { codigo: '037', nome: 'Banpará' },
  { codigo: '040', nome: 'Banco Cargill' },
  { codigo: '041', nome: 'Banrisul' },
  { codigo: '047', nome: 'Banese' },
  { codigo: '063', nome: 'Bradescard' },
  { codigo: '065', nome: 'Banco AndBank (Brasil)' },
  { codigo: '066', nome: 'Banco Morgan Stanley' },
  { codigo: '069', nome: 'Banco Crefisa' },
  { codigo: '070', nome: 'BRB – Banco de Brasília' },
  { codigo: '074', nome: 'Banco J. Safra' },
  { codigo: '075', nome: 'Banco ABN AMRO Clearing' },
  { codigo: '077', nome: 'Banco Inter' },
  { codigo: '082', nome: 'Banco Topázio' },
  { codigo: '083', nome: 'Banco da China Brasil' },
  { codigo: '094', nome: 'Banco Finaxis' },
  { codigo: '102', nome: 'XP Investimentos' },
  { codigo: '104', nome: 'Caixa Econômica Federal' },
  { codigo: '107', nome: 'Banco Bocom BBM' },
  { codigo: '119', nome: 'Banco Western Union' },
  { codigo: '120', nome: 'Banco Rodobens' },
  { codigo: '121', nome: 'Agibank' },
  { codigo: '125', nome: 'Banco Genial' },
  { codigo: '128', nome: 'Braza Bank' },
  { codigo: '129', nome: 'UBS BB Banco de Investimento' },
  { codigo: '136', nome: 'Unicred do Brasil' },
  { codigo: '144', nome: 'Ebury Banco de Câmbio' },
  { codigo: '146', nome: 'Banco Master' },
  { codigo: '197', nome: 'Stone' },
  { codigo: '208', nome: 'BTG Pactual' },
  { codigo: '212', nome: 'Banco Original' },
  { codigo: '217', nome: 'Banco John Deere' },
  { codigo: '218', nome: 'Banco BS2' },
  { codigo: '222', nome: 'Banco Crédit Agricole Brasil' },
  { codigo: '224', nome: 'Banco Fibra' },
  { codigo: '233', nome: 'Banco BMG' },
  { codigo: '237', nome: 'Bradesco' },
  { codigo: '243', nome: 'Banco Master (em liquidação)' },
  { codigo: '246', nome: 'Banco ABC Brasil' },
  { codigo: '249', nome: 'Banco Investcred Unibanco' },
  { codigo: '250', nome: 'Banco BMG Consignado' },
  { codigo: '254', nome: 'Paraná Banco' },
  { codigo: '260', nome: 'Nu Pagamentos (Nubank)' },
  { codigo: '265', nome: 'Banco Fator' },
  { codigo: '269', nome: 'Banco HSBC' },
  { codigo: '290', nome: 'PagBank (PagSeguro)' },
  { codigo: '299', nome: 'Banco Afinz' },
  { codigo: '318', nome: 'Banco BMG' },
  { codigo: '320', nome: 'Bank of China (Brasil)' },
  { codigo: '323', nome: 'Mercado Pago' },
  { codigo: '336', nome: 'Banco C6' },
  { codigo: '341', nome: 'Itaú Unibanco' },
  { codigo: '348', nome: 'Banco XP' },
  { codigo: '366', nome: 'Banco Société Générale Brasil' },
  { codigo: '370', nome: 'Banco Mizuho do Brasil' },
  { codigo: '376', nome: 'Banco J.P. Morgan' },
  { codigo: '380', nome: 'PicPay' },
  { codigo: '386', nome: 'Nu Financeira' },
  { codigo: '389', nome: 'Banco Mercantil do Brasil' },
  { codigo: '394', nome: 'Banco Bradesco Financiamentos' },
  { codigo: '399', nome: 'Kirton Bank' },
  { codigo: '403', nome: 'Cora' },
  { codigo: '412', nome: 'Social Bank' },
  { codigo: '422', nome: 'Banco Safra' },
  { codigo: '435', nome: 'Revolut' },
  { codigo: '456', nome: 'Banco MUFG Brasil' },
  { codigo: '461', nome: 'Asaas' },
  { codigo: '464', nome: 'Banco Sumitomo Mitsui Brasileiro' },
  { codigo: '473', nome: 'Banco Caixa Geral – Brasil' },
  { codigo: '477', nome: 'Citibank N.A.' },
  { codigo: '479', nome: 'Banco ItauBank' },
  { codigo: '487', nome: 'Deutsche Bank' },
  { codigo: '488', nome: 'JPMorgan Chase Bank' },
  { codigo: '496', nome: 'BBVA Brasil Banco de Investimento' },
  { codigo: '505', nome: 'Banco UBS (Brasil)' },
  { codigo: '536', nome: 'Neon' },
  { codigo: '600', nome: 'Banco Luso Brasileiro' },
  { codigo: '604', nome: 'Banco Industrial do Brasil' },
  { codigo: '610', nome: 'Banco VR' },
  { codigo: '611', nome: 'Banco Paulista' },
  { codigo: '612', nome: 'Banco Guanabara' },
  { codigo: '613', nome: 'Omni Banco' },
  { codigo: '620', nome: 'Revolut SCD' },
  { codigo: '623', nome: 'Banco Pan' },
  { codigo: '626', nome: 'Banco C6 Consignado' },
  { codigo: '633', nome: 'Banco Rendimento' },
  { codigo: '634', nome: 'Banco Triângulo (Tribanco)' },
  { codigo: '643', nome: 'Banco Pine' },
  { codigo: '654', nome: 'Banco Digimais' },
  { codigo: '655', nome: 'Banco Votorantim (BV)' },
  { codigo: '707', nome: 'Banco Daycoval' },
  { codigo: '712', nome: 'Ouribank' },
  { codigo: '745', nome: 'Banco Citibank' },
  { codigo: '747', nome: 'Banco Rabobank International Brasil' },
  { codigo: '748', nome: 'Sicredi' },
  { codigo: '751', nome: 'Scotiabank Brasil' },
  { codigo: '752', nome: 'Banco BNP Paribas Brasil' },
  { codigo: '756', nome: 'Sicoob' },
]

/**
 * Índice por código COMPE normalizado SEM zeros à esquerda ("1", "77", "237")
 * para busca O(1): "1", "001" e "0001" resolvem para o mesmo banco — e o
 * "077" e "77" também. (Índice com chave COM zeros deixava
 * buscarBancoPorCodigo('1') = undefined — o teste do autocomplete expôs.)
 */
const POR_CODIGO: Map<string, Banco> = new Map(
  BANCOS_BRASIL.map((b) => [normalizarCodigoBanco(b.codigo).replace(/^0+/, ''), b]),
)

/**
 * Busca um banco pelo código COMPE digitado. Tolerante a zeros à esquerda
 * ("7" e "077" acham o Inter) e a código inexistente (retorna null).
 */
export function buscarBancoPorCodigo(codigo: string): Banco | null {
  const digits = normalizarCodigoBanco(codigo).replace(/^0+/, '')
  if (!digits) return null
  return POR_CODIGO.get(digits) ?? null
}

/**
 * Busca bancos por parte do nome OU do código, para autocomplete.
 * Ordena: prefixo de nome > prefixo de código > ocorrência no meio.
 */
export function buscarBancosPorTermo(termo: string, limite = 8): Banco[] {
  const norm = normalizarTextoBanco(termo)
  if (!norm) return []
  const digits = normalizarCodigoBanco(termo)
  const soDigits = digits.length > 0 && normalizarTextoBanco(termo) === digits

  const nomePrefixo: Banco[] = []
  const nomeMeio: Banco[] = []
  const codPrefixo: Banco[] = []
  const codMeio: Banco[] = []

  for (const b of BANCOS_BRASIL) {
    const nomeNorm = normalizarTextoBanco(b.nome)
    const codNorm = normalizarCodigoBanco(b.codigo)
    if (nomeNorm.startsWith(norm)) {
      nomePrefixo.push(b)
    } else if (nomeNorm.includes(norm)) {
      nomeMeio.push(b)
    } else if (soDigits && codNorm.startsWith(digits)) {
      codPrefixo.push(b)
    } else if (soDigits && codNorm.includes(digits)) {
      codMeio.push(b)
    }
  }

  // Dentro de cada bucket, nome mais CURTO primeiro: o usuário digitou "brad"
  // e quer "Bradesco", não "Bradesco BBI" (o teste do autocomplete fixa isso).
  const porNome = (a: Banco, b: Banco) =>
    normalizarTextoBanco(a.nome).length - normalizarTextoBanco(b.nome).length
  nomePrefixo.sort(porNome)
  nomeMeio.sort(porNome)
  codPrefixo.sort((a, b) => a.codigo.length - b.codigo.length)
  codMeio.sort((a, b) => a.codigo.length - b.codigo.length)

  return [...nomePrefixo, ...nomeMeio, ...codPrefixo, ...codMeio].slice(0, limite)
}
