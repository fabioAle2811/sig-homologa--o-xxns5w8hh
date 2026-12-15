import React, { useState, useMemo, useEffect } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  LogOut,
  Menu,
  X,
  User,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  Search,
} from 'lucide-react'
import { GSDLogo } from '@/components/GSDLogo'
import { CommandPalette } from '@/components/CommandPalette'
import { useAuth } from '@/context/AuthContext'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { Modulo } from '@/types/permissoes'
import packageJson from '../../package.json'
import {
  HOME,
  navGroups,
  allScreens,
  findActiveHref,
  groupOfHref,
  type NavItem,
  type NavScreen,
} from '@/config/nav'

export const APP_VERSION = `v${packageJson.version}`

/* Tira acento e caixa para a busca do menu. "Conciliação", "conciliacao" e
   "CONCILIACAO" viram a mesma chave. Sem isso, a pressa do serviço vira
   resultado vazio — e tela não encontrada, para quem já não sabia o grupo,
   é o pior desfecho possível. */
const normalizar = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

export default function Layout() {
  const { user, role, getNivelModulo, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  /* Busca de telas SEMPRE VISÍVEL. O Ctrl+K existe, mas tecla escondida não
     resolve o caso real: "sei o nome da tela, não sei em que grupo ela mora".
     Sem acento e sem caixa, porque ninguém digita "Conciliação" com til
     quando está com pressa. */
  const [busca, setBusca] = useState('')

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })

  /* Grupos abertos: guardamos o ID do grupo, nunca o índice — índice muda
     quando um grupo novo entra, e o menu abriria a pasta errada. */
  const [openGroups, setOpenGroups] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('sidebar_groups')
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  })

  const isAdmin = role === 'Admin' || (user as { role?: string } | null)?.role === 'Admin'

  /* Href ativo de MAIOR comprimento (regra 5 do nav.ts): prefixo ingênuo
     acenderia Caixa e Validação de Caixa ao mesmo tempo. `/` só casa exato.
     BUG (12/12/2026): `activeHref` era usada em duas comparações e nunca
     declarada — o build passou verde e a tela quebrou em runtime com
     "activeHref is not defined". Declarado ANTES do deep-link effect, que
     usa activeGroup. */
  const activeHref = useMemo(() => findActiveHref(location.pathname), [location.pathname])
  const activeGroup = useMemo(() => groupOfHref(activeHref), [activeHref])

  /* `modulo` continua sendo PERMISSÃO. Grupo é navegação: o filtro é por item,
     e grupo sem item visível desaparece (não existe "em breve" no menu). */
  const canSee = useMemo(() => {
    return (screen: NavScreen): boolean => {
      if (isAdmin) return true
      if (screen.href === '/') return true
      if (screen.adminOnly) return false
      if (screen.modulo) return getNivelModulo(screen.modulo as Modulo) !== 'sem_acesso'
      return true
    }
  }, [isAdmin, getNivelModulo])

  const visibleGroups = useMemo(() => {
    return navGroups
      .map((g) => ({
        ...g,
        items: g.items.filter(canSee).map((item) => ({
          ...item,
          children: (item.children || []).filter(canSee),
        })),
      }))
      .filter((g) => g.items.length > 0)
  }, [canSee])

  /* Lista plana para o Ctrl+K — se o CommandPalette recebesse os grupos, a
     busca perderia todas as telas. */
  const visibleFlat = useMemo(() => {
    const out: NavItem[] = []
    if (canSee(HOME)) out.push(HOME)
    for (const g of visibleGroups) {
      for (const item of g.items) {
        out.push(item)
        for (const c of item.children || []) {
          if (c.href !== item.href) out.push({ ...c, icon: item.icon })
        }
      }
    }
    return out
  }, [visibleGroups, canSee])

  /* Resultado da busca do menu. Compara sem acento e sem caixa nas DUAS
     pontas: quem digita "conciliacao" acha "Conciliação", e quem digita
     "Conciliação" também. O grupo não entra na busca de propósito — o nome
     já está escrito acima, e casar por ele traria o grupo inteiro.
     A busca não substitui os grupos: ela aparece ACIMA deles, e some quando
     o campo está vazio. */
  const resultadosBusca = useMemo(() => {
    const termo = normalizar(busca)
    if (termo.length < 2) return []
    return visibleFlat.filter((s) => normalizar(s.title).includes(termo))
  }, [busca, visibleFlat])

  const buscando = normalizar(busca).length >= 2

  /* Deep link: o grupo da tela atual abre sozinho. Sem isso, abrir /dre por
     link direto chega com o Financeiro fechado e a pessoa não sabe onde está. */
  useEffect(() => {
    if (!activeGroup) return
    setOpenGroups((prev) => {
      if (prev.includes(activeGroup)) return prev
      const next = [...prev, activeGroup]
      try {
        localStorage.setItem('sidebar_groups', JSON.stringify(next))
      } catch {
        /* localStorage indisponível: abre só nesta sessão */
      }
      return next
    })
  }, [activeGroup])

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      try {
        localStorage.setItem('sidebar_groups', JSON.stringify(next))
      } catch (e) {
        console.error('Falha ao salvar grupos do menu', e)
      }
      return next
    })
  }

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('sidebar_collapsed', String(next))
      } catch (e) {
        console.error('Failed to save sidebar state', e)
      }
      return next
    })
  }

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const renderLink = (item: NavItem | NavScreen, isCollapsed: boolean, sub = false) => {
    const Icon = (item as NavItem).icon
    const isActive = activeHref === item.href

    const link = (
      <NavLink
        key={item.href}
        to={item.href}
        onClick={() => setMobileOpen(false)}
        className={cn(
          /* Grafite 03 (template): menu 12.5px, denso, canto reto */
          'sidebar-nav-item flex items-center gap-2.5 rounded-sm text-[12.5px] leading-tight transition-colors duration-150',
          isCollapsed ? 'justify-center w-10 h-10 mx-auto p-0' : 'px-2.5 py-1.5',
          sub && !isCollapsed && 'ml-3 pl-2.5 py-1 text-[12px]',
          isActive ? 'sidebar-nav-item-active font-medium' : 'text-[#b8aab4] font-normal',
        )}
        aria-current={isActive ? 'page' : undefined}
      >
        {!isCollapsed && !sub && Icon ? (
          <div className="relative shrink-0">
            <Icon
              className={cn(
                'w-5 h-5 sidebar-nav-icon transition-colors',
                isActive ? 'text-[var(--nav-accent-color)]' : 'text-[#b8aab4]',
              )}
            />
          </div>
        ) : null}
        {!isCollapsed && (
          <div className="flex-1 flex items-center justify-between min-w-0">
            <span className={cn('truncate', isActive ? 'font-semibold' : 'font-medium')}>
              {item.title}
            </span>
          </div>
        )}
      </NavLink>
    )

    if (isCollapsed) {
      return (
        <Tooltip key={item.href} delayDuration={0}>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right" sideOffset={12} className="font-medium text-xs">
            {item.title}
          </TooltipContent>
        </Tooltip>
      )
    }
    return link
  }

  const renderSidebarContent = (isCollapsed: boolean) => (
    <div className="flex flex-col h-full bg-sidebar text-sidebar-foreground">
      {/* Brand Header */}
      {isCollapsed ? (
        <div className="h-[73px] px-2 border-b border-sidebar-border flex items-center justify-between shrink-0">
          <div className="shrink-0 flex items-center justify-center">
            <GSDLogo size="sm" title="Grupo Santo Disco" />
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleCollapse}
            title="Expandir menu"
            aria-label="Expandir menu lateral"
            className="text-[#b8aab4] hover:text-sidebar-foreground hover:bg-sidebar-accent h-8 w-8 shrink-0"
          >
            <ChevronsRight className="w-4 h-4" />
          </Button>
        </div>
      ) : (
        <div className="p-4 border-b border-sidebar-border flex items-center justify-between h-[73px] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="shrink-0 flex items-center justify-center">
              <GSDLogo size="md" />
            </div>
            <div className="min-w-0 overflow-hidden">
              <span className="font-bold text-base text-sidebar-foreground tracking-tight block leading-tight truncate">
                Grupo Santo Disco
              </span>
              <span className="text-[11px] font-medium text-[#b8aab4] tracking-wide uppercase block truncate">
                Sistema Integrado de Gestão
              </span>
              <span className="text-[10px] font-mono text-[#b8aab4] block truncate leading-tight select-none">
                {APP_VERSION}
              </span>
            </div>
          </div>
          {!mobileOpen && (
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapse}
              title="Recolher menu"
              aria-label="Recolher menu lateral"
              className="hidden lg:flex text-[#b8aab4] hover:text-sidebar-foreground hover:bg-sidebar-accent h-8 w-8 shrink-0"
            >
              <ChevronsLeft className="w-4 h-4" />
            </Button>
          )}
          {mobileOpen && (
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden text-[#b8aab4] hover:text-sidebar-foreground h-8 w-8 shrink-0"
              onClick={() => setMobileOpen(false)}
            >
              <X className="w-5 h-5" />
            </Button>
          )}
        </div>
      )}

      {/* Navigation */}
      <nav
        aria-label="Navegação principal"
        className={cn(
          'flex-1 p-3 overflow-y-auto sidebar-scrollable',
          isCollapsed ? 'px-2 space-y-1' : 'space-y-2',
        )}
      >
        {/* Busca de telas — só aparece expandido. Recolhido, o menu é ícone e
            o Ctrl+K continua sendo o atalho. */}
        {!isCollapsed && (
          <div className="relative mb-1">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#b8aab4] pointer-events-none" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setBusca('')
                /* Enter abre o primeiro resultado: quem buscou já decidiu. */
                if (e.key === 'Enter' && resultadosBusca[0]) {
                  navigate(resultadosBusca[0].href)
                  setBusca('')
                  setMobileOpen(false)
                }
              }}
              placeholder="Buscar tela…"
              aria-label="Buscar tela no menu"
              className="h-8 w-full rounded-sm bg-sidebar-accent pl-7 pr-7 text-xs text-sidebar-foreground placeholder:text-[#b8aab4] border border-sidebar-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca('')}
                aria-label="Limpar busca de telas"
                className="absolute right-0.5 top-1/2 -translate-y-1/2 text-[#b8aab4] hover:text-sidebar-foreground h-7 w-7 flex items-center justify-center rounded-sm"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Resultado da busca, acima dos grupos. Estado vazio diz o que fazer,
            em vez de sumir e deixar a pessoa sem resposta. */}
        {!isCollapsed && buscando && (
          <div className="mb-1">
            {resultadosBusca.length === 0 ? (
              <p className="px-2.5 py-2 text-[11.5px] leading-snug text-[#b8aab4]">
                Nenhuma tela com “{busca}”. Tente parte do nome — “conc”, “caixa”.
              </p>
            ) : (
              <div className="space-y-0.5" role="list">
                {resultadosBusca.map((s) => {
                  const Icon = s.icon
                  return (
                    <NavLink
                      key={s.href}
                      to={s.href}
                      onClick={() => {
                        setBusca('')
                        setMobileOpen(false)
                      }}
                      className={cn(
                        'sidebar-nav-item flex items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[12.5px] leading-tight transition-colors duration-150',
                        s.href === activeHref
                          ? 'sidebar-nav-item-active font-medium'
                          : 'text-[#b8aab4] font-normal',
                      )}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span className="truncate">{s.title}</span>
                    </NavLink>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Buscando, os grupos saem de cena: o resultado já é a resposta. */}
        {!buscando && canSee(HOME) && renderLink(HOME, isCollapsed)}

        {!buscando &&
          visibleGroups.map((group) => {
            const isOpen = isCollapsed || openGroups.includes(group.id)
            const groupHasActive = activeGroup === group.id

            if (isCollapsed) {
              return (
                <React.Fragment key={group.id}>
                  {group.items.map((item) => renderLink(item, true))}
                </React.Fragment>
              )
            }

            return (
              <div key={group.id}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                  aria-controls={`grupo-${group.id}`}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-sm',
                    'text-[10.5px] font-semibold uppercase tracking-[0.08em] transition-colors',
                    groupHasActive
                      ? 'text-sidebar-foreground'
                      : 'text-[#b8aab4] hover:text-sidebar-foreground',
                  )}
                >
                  <span className="truncate">{group.title}</span>
                  <ChevronDown
                    className={cn(
                      'w-3.5 h-3.5 shrink-0 transition-transform duration-150',
                      isOpen ? 'rotate-0' : '-rotate-90',
                    )}
                  />
                </button>

                {isOpen && (
                  <div id={`grupo-${group.id}`} className="mt-0.5 space-y-0.5">
                    {group.items.map((item) => (
                      <React.Fragment key={item.href}>
                        {renderLink(item, false)}
                        {(item.children || [])
                          .filter((c) => c.href !== item.href)
                          .map((c) => renderLink(c, false, true))}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
      </nav>

      {/* User Footer */}
      {isCollapsed ? (
        <div className="p-2 border-t border-sidebar-border bg-[#1b0714] flex flex-col items-center gap-2 shrink-0">
          <Tooltip delayDuration={0}>
            <TooltipTrigger asChild>
              <div className="w-9 h-9 rounded-full bg-sidebar-primary text-sidebar-primary-foreground flex items-center justify-center shrink-0 cursor-default">
                <User className="w-5 h-5" />
              </div>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={12}>
              <p className="font-semibold text-xs text-foreground">
                {user?.name || user?.email?.split('@')[0] || 'Usuário'}
              </p>
              <p className="text-[11px] text-muted-foreground">{user?.email}</p>
            </TooltipContent>
          </Tooltip>

          <Tooltip delayDuration={0}>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                aria-label="Sair do sistema"
                className="text-[#b8aab4] hover:text-[#DC2626] hover:bg-sidebar-accent h-9 w-9 rounded-sm shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={12}>
              Sair do sistema
            </TooltipContent>
          </Tooltip>
        </div>
      ) : (
        <div className="p-4 border-t border-sidebar-border bg-[#1b0714] shrink-0">
          <div className="flex items-center justify-between gap-2 p-2 rounded-sm bg-sidebar-accent border border-sidebar-border shadow-2xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-sidebar-primary text-sidebar-primary-foreground flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-sidebar-foreground truncate">
                  {user?.name || user?.email?.split('@')[0] || 'Usuário'}
                </p>
                <p className="text-[11px] text-[#b8aab4] truncate">{user?.email}</p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              title="Sair do sistema"
              aria-label="Sair do sistema"
              className="text-[#b8aab4] hover:text-[#DC2626] hover:bg-sidebar-accent h-8 w-8 shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div className="min-h-screen bg-background flex flex-col lg:flex-row text-foreground">
      <CommandPalette items={visibleFlat} />
      {/* Desktop Fixed Sidebar */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground fixed inset-y-0 left-0 z-30 transition-all duration-300 ease-in-out',
          collapsed ? 'w-[64px]' : 'w-[210px]',
        )}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      {/* Mobile Header Bar */}
      <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-sidebar text-sidebar-foreground border-b border-sidebar-border sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <div className="shrink-0 flex items-center justify-center">
            <GSDLogo size="sm" />
          </div>
          <div>
            <span className="font-bold text-base text-sidebar-foreground tracking-tight block leading-tight">
              Grupo Santo Disco
            </span>
            <span className="text-[10px] font-mono text-[#b8aab4] block leading-tight select-none">
              {APP_VERSION}
            </span>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setMobileOpen(true)}
          aria-label="Abrir menu de navegação"
          className="text-sidebar-foreground hover:bg-sidebar-accent"
        >
          <Menu className="w-5 h-5 text-sidebar-foreground" />
        </Button>
      </div>

      {/* Mobile Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          className="p-0 w-[268px] bg-sidebar text-sidebar-foreground border-r border-sidebar-border"
        >
          <SheetTitle className="sr-only">Navegação Principal</SheetTitle>
          {renderSidebarContent(false)}
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <main
        className={cn(
          'flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out bg-background text-foreground',
          collapsed ? 'lg:pl-[64px]' : 'lg:pl-[210px]',
        )}
      >
        <div className="flex-1 p-4 lg:px-5 lg:py-4 max-w-none w-full">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
