import React, { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Toaster } from '@/components/ui/toaster'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/context/AuthContext'

import Layout from '@/components/Layout'
import ProtectedRoute from '@/components/ProtectedRoute'

import ErrorBoundary from '@/components/ErrorBoundary'

const Login = lazy(() => import('@/pages/Login'))
const RedefinirSenha = lazy(() => import('@/pages/RedefinirSenha'))
const Index = lazy(() => import('@/pages/Index'))
const Insumos = lazy(() => import('@/pages/Insumos'))
const EstoqueMovimentos = lazy(() => import('@/pages/EstoqueMovimentos'))
const FechamentoEstoquePage = lazy(() => import('@/pages/FechamentoEstoque'))
const InsumoEditor = lazy(() => import('@/pages/InsumoEditor'))
const VinculacaoInsumos = lazy(() => import('@/pages/VinculacaoInsumos'))
const DeParaGestao = lazy(() => import('@/pages/DeParaGestao'))
const DeparaPendentes = lazy(() => import('@/pages/DeparaPendentes'))
const Grupos = lazy(() => import('@/pages/Grupos'))
const Importar = lazy(() => import('@/pages/Importar'))
const ErrosImportacao = lazy(() => import('@/pages/ErrosImportacao'))
const ConsolidarFavorecidos = lazy(() => import('@/pages/ConsolidarFavorecidos'))
const ImportarFavorecidos = lazy(() => import('@/pages/ImportarFavorecidos'))
const Contagens = lazy(() => import('@/pages/Contagens'))
const ContagemPublica = lazy(() => import('@/pages/ContagemPublica'))
const Cadastros = lazy(() => import('@/pages/Cadastros'))
const F360Teste = lazy(() => import('@/pages/F360Teste'))
const F360Integracao = lazy(() => import('@/pages/F360Integracao'))
const Favorecidos = lazy(() => import('@/pages/Favorecidos'))
const PlanoContas = lazy(() => import('@/pages/PlanoContas'))
const Produtos = lazy(() => import('@/pages/Produtos'))
const ProdutoEditor = lazy(() => import('@/pages/ProdutoEditor'))
const FichaTecnica = lazy(() => import('@/pages/FichaTecnica'))
const NotFound = lazy(() => import('@/pages/NotFound'))
const F360SyncDetail = lazy(() => import('@/pages/F360SyncDetail'))
const Usuarios = lazy(() => import('@/pages/Usuarios'))
const Ambientes = lazy(() => import('@/pages/Ambientes'))
const AmbienteEditor = lazy(() => import('@/pages/AmbienteEditor'))
const Templates = lazy(() => import('@/pages/Templates'))
const TemplateEditor = lazy(() => import('@/pages/TemplateEditor'))
const Compromissos = lazy(() => import('@/pages/Compromissos'))
const CompromissoNew = lazy(() => import('@/pages/CompromissoNew'))
const CompromissoDetail = lazy(() => import('@/pages/CompromissoDetail'))
const Lancamentos = lazy(() => import('@/pages/Lancamentos'))
const Faturas = lazy(() => import('@/pages/Faturas'))
const Conciliacao = lazy(() => import('@/pages/Conciliacao'))
const ConciliacaoVendas = lazy(() => import('@/pages/ConciliacaoVendas'))
const DRE = lazy(() => import('@/pages/DRE'))
const NfeFila = lazy(() => import('@/pages/NfeFila'))
const NfeRecebimentos = lazy(() => import('@/pages/NfeRecebimentos'))
const Caixa = lazy(() => import('@/pages/Caixa'))
const CaixaValidacao = lazy(() => import('@/pages/CaixaValidacao'))
const Vendas = lazy(() => import('@/pages/Vendas'))
const Clientes = lazy(() => import('@/pages/Clientes'))
const IfoodFinancial = lazy(() => import('@/pages/IfoodFinancial'))
const ItensVendidos = lazy(() => import('@/pages/ItensVendidos'))
const Kardex = lazy(() => import('@/pages/Kardex'))
const ListaCompras = lazy(() => import('@/pages/ListaCompras'))
const ConsumoEquipe = lazy(() => import('@/pages/ConsumoEquipe'))
const DreAnalise = lazy(() => import('@/pages/DreAnalise'))
const Pagamentos = lazy(() => import('@/pages/Pagamentos'))
const CardapioDePara = lazy(() => import('@/pages/CardapioDePara'))

const PageSuspenseFallback = () => (
  <div className="flex items-center justify-center min-h-screen">
    <Loader2 className="w-6 h-6 text-muted-foreground animate-spin" />
  </div>
)

const App = () => (
  <BrowserRouter>
    <AuthProvider>
      <TooltipProvider>
        {/* Feedback padrao do SIG: um unico toaster (shadcn/Radix, hooks/use-toast).
            O <Sonner /> ficava montado aqui ao lado e nunca foi chamado: o projeto
            tem 0 chamadas de toast do sonner (medido 13/12/2026: 659 pontos de
            toast, todos do shadcn). Custava 64,3 KB de sonner + 3,3 KB de
            next-themes no chunk principal, e criava uma segunda regiao de
            acessibilidade vazia ("Notifications alt+T") ao lado da real. */}
        <Toaster />
        <Suspense fallback={<PageSuspenseFallback />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/redefinir-senha" element={<RedefinirSenha />} />
            <Route path="/reset-password" element={<RedefinirSenha />} />
            <Route
              path="/contagens/l/:token"
              element={
                <ErrorBoundary
                  fallbackTitle="Erro ao carregar contagem de estoque."
                  fallbackDescription="Ocorreu um problema ao exibir os dados desta contagem. Use o botão abaixo para recarregar ou copie os detalhes técnicos do erro."
                >
                  <ContagemPublica />
                </ErrorBoundary>
              }
            />

            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                {/* Visão Geral: sempre visível para usuários autenticados */}
                <Route path="/" element={<Index />} />

                {/* Módulo Caixa (Fase A e Fase B) — exige caixa_diario (lei: item sem módulo vaza para todos) */}
                <Route element={<ProtectedRoute modulo="caixa_diario" />}>
                  <Route
                    path="/caixa"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar módulo Caixa. Tente novamente.">
                        <Caixa />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/caixa/validacao"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar validação de caixa. Tente novamente.">
                        <CaixaValidacao />
                      </ErrorBoundary>
                    }
                  />
                </Route>

                {/* Módulo: Estoque */}
                <Route element={<ProtectedRoute modulo="estoque" />}>
                  <Route path="/insumos" element={<Insumos />} />
                  <Route
                    path="/estoque-movimentos"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar movimentações de estoque. Tente novamente.">
                        <EstoqueMovimentos />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/estoque/fechamento"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar fechamento de estoque. Tente novamente.">
                        <FechamentoEstoquePage />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/lista-compras"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar a lista de compras. Tente novamente.">
                        <ListaCompras />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/kardex"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar kardex. Tente novamente.">
                        <Kardex />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/insumos/:id"
                    element={
                      <ErrorBoundary>
                        <InsumoEditor />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/vinculacao-insumos"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar vinculação de insumos. Tente novamente.">
                        <VinculacaoInsumos />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/de-para-pendentes"
                    element={
                      <Suspense fallback={<PageSuspenseFallback />}>
                        <DeparaPendentes />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/de-para"
                    element={
                      <ErrorBoundary>
                        <DeParaGestao />
                      </ErrorBoundary>
                    }
                  />
                  <Route path="/grupos" element={<Grupos />} />
                  <Route path="/importar" element={<Importar />} />
                  <Route
                    path="/fornecedores"
                    element={
                      <ErrorBoundary>
                        <Favorecidos />
                      </ErrorBoundary>
                    }
                  />
                  <Route path="/consolidar-favorecidos" element={<ConsolidarFavorecidos />} />
                  <Route path="/importar-favorecidos" element={<ImportarFavorecidos />} />
                  <Route
                    path="/contagens"
                    element={
                      <ErrorBoundary>
                        <Contagens />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/contagens/:id"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar os detalhes da contagem.">
                        <Contagens />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/ambientes"
                    element={
                      <ErrorBoundary>
                        <Ambientes />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/ambientes/new"
                    element={
                      <ErrorBoundary>
                        <AmbienteEditor />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/ambientes/:id"
                    element={
                      <ErrorBoundary>
                        <AmbienteEditor />
                      </ErrorBoundary>
                    }
                  />
                  <Route path="/templates" element={<Templates />} />
                  <Route path="/templates/:id" element={<TemplateEditor />} />
                  <Route path="/cadastros" element={<Cadastros />} />
                  <Route path="/produtos" element={<Produtos />} />
                  <Route
                    path="/produtos/:id"
                    element={
                      <ErrorBoundary>
                        <ProdutoEditor />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/produtos/:id/editar"
                    element={
                      <ErrorBoundary>
                        <ProdutoEditor />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/produtos/:id/ficha-tecnica"
                    element={
                      <ErrorBoundary>
                        <FichaTecnica />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/ficha-tecnica"
                    element={
                      <ErrorBoundary>
                        <FichaTecnica />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/cardapios/de-para"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar o De-Para do cardápio. Tente novamente.">
                        <CardapioDePara />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/erros-importacao"
                    element={
                      <ErrorBoundary>
                        <ErrosImportacao />
                      </ErrorBoundary>
                    }
                  />
                </Route>

                {/* Consumo da Equipe — modulo PROPRIO (antes vivia sob o bloco estoque) */}
                <Route element={<ProtectedRoute modulo="consumo_diario" />}>
                  <Route
                    path="/consumo-equipe"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar consumo da equipe. Tente novamente.">
                        <ConsumoEquipe />
                      </ErrorBoundary>
                    }
                  />
                </Route>

                {/* Compromissos — FINANCEIRO (o menu ja pedia financeiro; a rota pedia estoque) */}
                <Route element={<ProtectedRoute modulo="financeiro" />}>
                  <Route
                    path="/compromissos"
                    element={
                      <ErrorBoundary>
                        <Compromissos />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/compromissos/new"
                    element={
                      <ErrorBoundary>
                        <CompromissoNew />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/compromissos/:id"
                    element={
                      <ErrorBoundary>
                        <CompromissoDetail />
                      </ErrorBoundary>
                    }
                  />
                </Route>

                {/* Plano de Contas — ADMINISTRACAO CENTRAL (cadastro central protegido pelo modulo errado) */}
                <Route element={<ProtectedRoute modulo="administracao_central" />}>
                  <Route path="/plano-contas" element={<PlanoContas />} />
                </Route>

                {/* Módulo: Financeiro */}
                <Route element={<ProtectedRoute modulo="financeiro" />}>
                  <Route
                    path="/lancamentos"
                    element={
                      <ErrorBoundary>
                        <Lancamentos />
                      </ErrorBoundary>
                    }
                  />
                  {/* FILA DA NF-E — estava `Navigate to="/lancamentos"`: a pagina era
                      importada e nunca renderizava, entao a fila humana da nota nao existia
                      por nenhum caminho. Restaurada (11/12/2026). */}
                  <Route
                    path="/nfe-fila"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar a fila da NF-e. Tente novamente.">
                        <NfeFila />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/nfe-recebimentos"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar recebimentos automáticos de NF-e.">
                        <NfeRecebimentos />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/vendas"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar vendas. Tente novamente.">
                        <Vendas />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/clientes"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar clientes. Tente novamente.">
                        <Clientes />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/faturas"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar faturas. Tente novamente.">
                        <Faturas />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/conciliacao"
                    element={
                      <ErrorBoundary>
                        <Conciliacao />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/conciliacao-vendas"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar conciliação de vendas. Tente novamente.">
                        <ConciliacaoVendas />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/ifood-financial"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar Financial iFood. Tente novamente.">
                        <IfoodFinancial />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/pagamentos"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar pagamentos. Tente novamente.">
                        <Pagamentos />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/itens-vendidos"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar itens vendidos. Tente novamente.">
                        <ItensVendidos />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/dre"
                    element={
                      <ErrorBoundary>
                        <DRE />
                      </ErrorBoundary>
                    }
                  />
                  <Route
                    path="/dre-analise"
                    element={
                      <ErrorBoundary fallbackTitle="Erro ao carregar a análise da DRE. Tente novamente.">
                        <DreAnalise />
                      </ErrorBoundary>
                    }
                  />
                  <Route path="/f360-teste" element={<F360Teste />} />
                  <Route path="/f360-integracao" element={<F360Integracao />} />
                  <Route path="/f360-syncs/:id" element={<F360SyncDetail />} />
                </Route>

                {/* Usuários: exclusivo Admin */}
                <Route element={<ProtectedRoute adminOnly />}>
                  <Route
                    path="/usuarios"
                    element={
                      <ErrorBoundary>
                        <Usuarios />
                      </ErrorBoundary>
                    }
                  />
                </Route>
              </Route>
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </TooltipProvider>
    </AuthProvider>
  </BrowserRouter>
)

export default App
