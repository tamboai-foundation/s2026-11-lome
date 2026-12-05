import { useEffect, useState } from 'react'
import { accountBridge, type User } from './lib/bridge'
import { coreFailureReason, isDemoMode, startTModeler } from './lib/tm'
import Splash from './components/Splash'
import Auth from './components/Auth'
import Shell from './components/Shell'

type Phase = 'splash' | 'auth' | 'home'

/**
 * Bandeau d'état du stockage. Il rend VISIBLE le mode réellement utilisé :
 * - démo : données fictives, rien n'est persisté dans TModeler ;
 * - noyau indisponible : l'application ne peut rien enregistrer (les écritures échouent).
 * F1-16 est validée sur le mode core, jamais sur un repli silencieux.
 */
function StorageBanner() {
  const failure = coreFailureReason()
  if (failure === null) return null
  if (failure === 'DEMO_MODE') {
    return (
      <div role="status" className="bg-amber-100 text-amber-900 text-[13px] px-4 py-2 text-center">
        Mode démo : les données sont fictives et ne sont pas enregistrées dans TModeler.
      </div>
    )
  }
  return (
    <div role="alert" className="bg-negative/10 text-negative text-[13px] px-4 py-2 text-center">
      TModeler indisponible : aucune écriture n'est enregistrée. Rechargez la page ou vérifiez le build du core.
    </div>
  )
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('splash')
  const [user, setUser] = useState<User | null>(null)
  const [demo, setDemo] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      await startTModeler()
      setDemo(isDemoMode())
      const u = await accountBridge.restoreSession().catch(() => null)
      if (!alive) return
      setUser(u)
      setPhase(u ? 'home' : 'auth')
    })()
    return () => {
      alive = false
    }
  }, [])

  if (phase === 'splash') return <Splash />
  return (
    <div className="h-full flex flex-col">
      <StorageBanner />
      <div className="flex-1 min-h-0">
        {phase === 'auth' || !user ? (
          <Auth
            onDone={(u) => {
              setUser(u)
              setPhase('home')
            }}
          />
        ) : (
          <Shell
            key={demo ? 'demo' : 'core'}
            user={user}
            onLogout={async () => {
              await accountBridge.logout()
              setUser(null)
              setPhase('auth')
            }}
          />
        )}
      </div>
    </div>
  )
}
