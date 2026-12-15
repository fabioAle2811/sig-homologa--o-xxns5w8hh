import React, { useState } from 'react'
import { useNavigate, Navigate, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react'
import { GSDLogo } from '@/components/GSDLogo'
import { useAuth } from '@/context/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'

function isNetworkOrServerError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { status?: number; message?: string }
  if (err.status === 0 || (err.status !== undefined && err.status >= 500)) return true
  const msg = (err.message || '').toLowerCase()
  return (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('connection') ||
    msg.includes('timeout')
  )
}

function isInvalidCredentialsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { status?: number; message?: string }
  if (err.status === 400) {
    const msg = (err.message || '').toLowerCase()
    return (
      msg.includes('failed to authenticate') ||
      msg.includes('invalid') ||
      msg.includes('credentials')
    )
  }
  return false
}

export default function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isNetworkError, setIsNetworkError] = useState(false)

  // Recuperação de senha inline
  const [showForgot, setShowForgot] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotLoading, setForgotLoading] = useState(false)
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null)
  const [forgotError, setForgotError] = useState<string | null>(null)

  const sessionExpiredReason = searchParams.get('motivo') === 'sessao_expirada'

  if (user) {
    return <Navigate to="/" replace />
  }

  const handleLoginSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setErrorMessage(null)
    setIsNetworkError(false)
    setLoading(true)

    try {
      await login(email, password)
      navigate('/')
    } catch (err) {
      if (isNetworkOrServerError(err)) {
        setIsNetworkError(true)
        setErrorMessage('Serviço temporariamente indisponível. Tente novamente em alguns minutos.')
      } else if (isInvalidCredentialsError(err)) {
        setIsNetworkError(false)
        setErrorMessage('E-mail ou senha incorretos.')
      } else {
        setIsNetworkError(false)
        setErrorMessage(
          getErrorMessage(err) ||
            'Não foi possível autenticar. Verifique seus dados e tente novamente.',
        )
      }
    } finally {
      setLoading(false)
    }
  }

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setForgotError(null)
    setForgotSuccess(null)
    setForgotLoading(true)

    try {
      await pb.collection('users').requestPasswordReset(forgotEmail.trim())
      setForgotSuccess('Se este e-mail estiver cadastrado, você receberá um link de recuperação.')
    } catch (err) {
      if (isNetworkOrServerError(err)) {
        setForgotError('Serviço temporariamente indisponível. Tente novamente em alguns minutos.')
      } else {
        // Trata erro amigável caso SMTP não esteja configurado no PocketBase ou erro 4xx
        const msg = getErrorMessage(err)
        if (msg && !msg.toLowerCase().includes('something went wrong')) {
          setForgotError(msg)
        } else {
          setForgotError(
            'Não foi possível enviar o e-mail de recuperação. Tente novamente mais tarde ou contate o administrador.',
          )
        }
      }
    } finally {
      setForgotLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f6f1ea] bg-gradient-to-br from-[#f6f1ea] via-[#f3e9e3] to-[#ebe2d8] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-[#a7c5c9]/40 p-8 space-y-8 animate-in fade-in zoom-in-95 duration-200">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center mb-1">
            <GSDLogo size="lg" className="rounded-2xl" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#6a1228]">Grupo Santo Disco</h1>
          <p className="text-sm text-[#6a1228]/70">
            Sistema de Gestão de Estoque e Plano de Contas
          </p>
        </div>

        {sessionExpiredReason && !errorMessage && (
          <div className="p-3.5 rounded-lg bg-[#FFF7ED] border border-[#FED7AA] text-[#C2410C] text-xs font-medium leading-relaxed flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#C2410C]" />
            <span>Sua sessão expirou. Faça login novamente.</span>
          </div>
        )}

        {!showForgot ? (
          <form onSubmit={handleLoginSubmit} className="space-y-5">
            {errorMessage && (
              <div className="p-3.5 rounded-lg bg-[#FEE2E2] border border-[#FCA5A5] text-[#DC2626] text-xs font-medium leading-relaxed space-y-2 animate-in fade-in">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                  <span className="flex-1">{errorMessage}</span>
                </div>
                {isNetworkError && (
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleLoginSubmit()}
                      disabled={loading || !email || !password}
                      className="h-8 text-xs font-medium bg-white hover:bg-neutral-50 text-[#DC2626] border-[#FCA5A5] min-h-[36px]"
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                      Tentar novamente
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label
                htmlFor="email"
                className="text-xs font-semibold uppercase tracking-wider text-[#78716C]"
              >
                E-mail
              </Label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A29E]" />
                <Input
                  id="email"
                  type="email"
                  required
                  placeholder="seu.email@restaurante.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-9 bg-white border-[#a7c5c9] focus-visible:ring-[#912b45]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="password"
                className="text-xs font-semibold uppercase tracking-wider text-[#6a1228]/80"
              >
                Senha
              </Label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#a7c5c9]" />
                <Input
                  id="password"
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-9 bg-white border-[#a7c5c9] focus-visible:ring-[#912b45]"
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-[#912b45] hover:bg-[#731e34] text-[#f6f1ea] font-medium py-2.5 h-11 rounded-lg transition-colors shadow-sm min-h-[44px]"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Entrando…
                </span>
              ) : (
                'Entrar no Sistema'
              )}
            </Button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowForgot(true)
                  setForgotEmail(email)
                  setErrorMessage(null)
                  setForgotError(null)
                  setForgotSuccess(null)
                }}
                className="text-xs font-medium text-[#6a1228]/80 hover:text-[#912b45] underline-offset-4 hover:underline transition-colors py-2 px-3 rounded inline-flex items-center justify-center min-h-[44px]"
              >
                Esqueci minha senha
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setShowForgot(false)
                  setForgotError(null)
                  setForgotSuccess(null)
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6a1228]/80 hover:text-[#6a1228] transition-colors py-1.5 -ml-1 min-h-[44px]"
              >
                <ChevronLeft className="w-4 h-4" />
                Voltar para o login
              </button>
              <h2 className="text-base font-semibold text-[#6a1228]">Recuperar senha</h2>
              <p className="text-xs text-[#6a1228]/80 leading-relaxed">
                Informe o e-mail cadastrado na sua conta para enviarmos as instruções de
                redefinição.
              </p>
            </div>

            {forgotSuccess ? (
              <div className="p-4 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium leading-relaxed space-y-3 animate-in fade-in">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#059669]" />
                  <span>{forgotSuccess}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowForgot(false)
                    setForgotSuccess(null)
                  }}
                  className="w-full text-xs font-medium bg-white hover:bg-neutral-50 text-[#065F46] border-[#A7F3D0] min-h-[44px]"
                >
                  Voltar ao login
                </Button>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                {forgotError && (
                  <div className="p-3.5 rounded-lg bg-[#FEE2E2] border border-[#FCA5A5] text-[#DC2626] text-xs font-medium leading-relaxed space-y-2 animate-in fade-in">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                      <span className="flex-1">{forgotError}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label
                    htmlFor="forgot-email"
                    className="text-xs font-semibold uppercase tracking-wider text-[#6a1228]/80"
                  >
                    E-mail cadastrado
                  </Label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#a7c5c9]" />
                    <Input
                      id="forgot-email"
                      type="email"
                      required
                      placeholder="seu.email@restaurante.com.br"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className="pl-9 bg-white border-[#a7c5c9] focus-visible:ring-[#912b45]"
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={forgotLoading}
                  className="w-full bg-[#912b45] hover:bg-[#731e34] text-[#f6f1ea] font-medium py-2.5 h-11 rounded-lg transition-colors shadow-sm min-h-[44px]"
                >
                  {forgotLoading ? (
                    <span className="flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Enviando…
                    </span>
                  ) : (
                    'Enviar link de recuperação'
                  )}
                </Button>
              </form>
            )}
          </div>
        )}

        <div className="pt-2 text-center text-xs text-[#a7c5c9]">
          Acesso restrito à equipe autorizada Grupo Santo Disco
        </div>
      </div>
    </div>
  )
}
