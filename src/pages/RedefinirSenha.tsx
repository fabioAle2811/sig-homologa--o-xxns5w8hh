import React, { useState } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock } from 'lucide-react'
import { GSDLogo } from '@/components/GSDLogo'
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
import { toast } from '@/hooks/use-toast'

export default function RedefinirSenha() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const token = searchParams.get('token') || ''

  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSuccess, setIsSuccess] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!token) {
      setErrorMessage('Link de recuperação inválido ou expirado. Solicite um novo.')
      return
    }

    if (password.length < 8) {
      setErrorMessage('A senha deve ter pelo menos 8 caracteres.')
      return
    }

    if (password !== passwordConfirm) {
      setErrorMessage('As senhas digitadas não coincidem.')
      return
    }

    setLoading(true)

    try {
      await pb.collection('users').confirmPasswordReset(token, password, passwordConfirm)
      setIsSuccess(true)
      toast({
        title: 'Senha redefinida com sucesso!',
        description: 'Faça login com sua nova senha.',
      })
      setTimeout(() => {
        navigate('/login', { replace: true })
      }, 2000)
    } catch (err) {
      if (isNetworkOrServerError(err)) {
        setErrorMessage('Serviço temporariamente indisponível. Tente novamente em alguns minutos.')
      } else {
        // Token inválido, expirado ou erro 400
        const rawMsg = getErrorMessage(err)
        if (
          rawMsg.toLowerCase().includes('token') ||
          rawMsg.toLowerCase().includes('invalid') ||
          rawMsg.toLowerCase().includes('expire')
        ) {
          setErrorMessage('Link de recuperação inválido ou expirado. Solicite um novo.')
        } else {
          setErrorMessage(rawMsg || 'Não foi possível redefinir sua senha. Solicite um novo link.')
        }
      }
    } finally {
      setLoading(false)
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
          <p className="text-sm text-[#6a1228]/70">Redefinição de Senha</p>
        </div>

        {!token ? (
          <div className="space-y-4 animate-in fade-in">
            <div className="p-3.5 rounded-lg bg-[#FEE2E2] border border-[#FCA5A5] text-[#DC2626] text-xs font-medium leading-relaxed flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>Link de recuperação inválido ou expirado. Solicite um novo.</span>
            </div>
            <Button
              asChild
              className="w-full bg-[#912b45] hover:bg-[#731e34] text-[#f6f1ea] font-medium py-2.5 h-11 rounded-lg transition-colors min-h-[44px]"
            >
              <Link to="/login">Voltar para o Login</Link>
            </Button>
          </div>
        ) : isSuccess ? (
          <div className="p-4 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium leading-relaxed space-y-3 animate-in fade-in">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#059669]" />
              <div className="space-y-1">
                <p className="font-semibold text-sm">Senha redefinida com sucesso!</p>
                <p>Você será redirecionado para o login em instantes...</p>
              </div>
            </div>
            <Button
              asChild
              variant="outline"
              className="w-full text-xs font-medium bg-white hover:bg-neutral-50 text-[#065F46] border-[#A7F3D0] min-h-[44px]"
            >
              <Link to="/login">Ir para o login agora</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {errorMessage && (
              <div className="p-3.5 rounded-lg bg-[#FEE2E2] border border-[#FCA5A5] text-[#DC2626] text-xs font-medium leading-relaxed flex items-start gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <span className="flex-1">{errorMessage}</span>
              </div>
            )}

            <div className="space-y-2">
              <Label
                htmlFor="new-password"
                className="text-xs font-semibold uppercase tracking-wider text-[#6a1228]/80"
              >
                Nova Senha
              </Label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#a7c5c9]" />
                <Input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Mínimo de 8 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-9 pr-10 bg-white border-[#a7c5c9] focus-visible:ring-[#912b45]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#a7c5c9] hover:text-[#6a1228] p-1 rounded min-h-[36px] min-w-[36px] flex items-center justify-center"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[#6a1228]/70">
                A senha deve conter pelo menos 8 caracteres.
              </p>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="confirm-password"
                className="text-xs font-semibold uppercase tracking-wider text-[#6a1228]/80"
              >
                Confirmar Nova Senha
              </Label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#a7c5c9]" />
                <Input
                  id="confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Repita a nova senha"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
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
                  <Loader2 className="w-4 h-4 animate-spin" /> Salvando nova senha…
                </span>
              ) : (
                'Salvar nova senha'
              )}
            </Button>

            <div className="text-center pt-1">
              <Link
                to="/login"
                className="text-xs font-medium text-[#6a1228]/80 hover:text-[#912b45] inline-flex items-center gap-1.5 py-2 px-3 rounded min-h-[44px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar para o login
              </Link>
            </div>
          </form>
        )}

        <div className="pt-2 text-center text-xs text-[#a7c5c9]">
          Acesso restrito à equipe autorizada Grupo Santo Disco
        </div>
      </div>
    </div>
  )
}
