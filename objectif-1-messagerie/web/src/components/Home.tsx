import { useEffect, useRef, useState } from 'react'
import { live, type Conversation, type Message, type MessagingBridge, type User } from '../lib/bridge'
import ConversationView from './ConversationView'

const FILTERS = ['Toutes', 'Non lues', 'Épinglées', 'Archivées'] as const
type Filter = (typeof FILTERS)[number]

/**
 * Abonnement aux ponts : ils émettent après confirmation d'une écriture (ou à l'arrivée d'une lecture)
 * et `read` renvoie immédiatement la dernière valeur connue. Aucun rendu n'attend une Promise.
 */
export function useBridge<T>(bridge: { subscribe(listener: () => void): () => void }, read: () => T): T {
  const [version, setVersion] = useState(0)
  // `read` dans une ref : la fonction est recréée à chaque rendu (fermeture sur une nouvelle clé),
  // sans pour autant réabonner.
  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => {
    // Un seul abonnement par pont ; le nettoyage le retire au démontage ou au changement de pont.
    const off = bridge.subscribe(() => setVersion((v) => v + 1))
    // Une lecture peut aboutir entre le rendu et cet abonnement (lecture TGate rapide après
    // connexion) : ce rendu supplémentaire affiche la valeur déjà présente dans le cache.
    setVersion((v) => v + 1)
    return off
  }, [bridge])
  // `ReadCache.read()` relance la lecture si nécessaire (dédupliquée par `pending`).
  // Aucune minuterie, donc aucun risque de boucle de rendu.
  const value = readRef.current()
  void version
  return value
}

export const hour = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <div
      className="rounded-full bg-brand-100 text-brand-dark font-bold flex items-center justify-center shrink-0"
      style={{ width: size, height: size, fontSize: size / 2.4 }}
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
  )
}

export default function Home({ user, bridge, onLogout, openChatWith, onChatOpened, onNewConversation }: { user: User; bridge: MessagingBridge; onLogout: () => void; openChatWith?: User | null; onChatOpened?: () => void; onNewConversation?: () => void }) {
  const convs = useBridge(bridge, () => live.messaging.conversations())
  const [selected, setSelected] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('Toutes')
  const [error, setError] = useState('')
  // Force un rendu quand le pont émet (nouvelle conversation, relecture) : sans ça, une
  // conversation créée après le premier rendu n'apparaît pas dans `convs`.
  const [, setVersion] = useState(0)

  const shown = convs
    .filter((c) => {
      if (filter === 'Archivées') return c.archived
      if (c.archived) return false
      if (filter === 'Non lues') return c.unread > 0
      if (filter === 'Épinglées') return c.pinned
      return true
    })
    .filter((c) => c.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))

  const current = convs.find((c) => c.id === selected)

  // « Écrire un message » depuis l'écran Personnes : ouvre la conversation privée de cette personne
  // (réutilisée si elle existe). Une erreur doit être affichée, pas ignorée.
  // On abonne l'écran AVANT l'ouverture : la liste des conversations doit se rafraîchir quand elle
  // change, sans quoi `current` (calculé depuis la liste) reste introuvable et rien ne s'affiche.
  useEffect(() => {
    const off = bridge.subscribe(() => setVersion((v) => v + 1))
    return off
  }, [bridge])

  useEffect(() => {
    if (!openChatWith) return
    bridge
      .createConversation(openChatWith.name, openChatWith)
      .then((id) => { setError(''); setSelected(id) })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Conversation impossible à ouvrir'))
    onChatOpened?.()
  }, [openChatWith, bridge, onChatOpened])

  /**
   * « + Nouveau » ne crée plus une conversation à un seul membre (invisible pour les autres) :
   * on dirige vers l'écran Personnes, où l'on choisit à qui écrire (conversation privée à deux).
   */
  function newConversation() {
    onNewConversation?.()
  }

  return (
    <div className="h-full flex bg-page">
      <aside className="w-[360px] shrink-0 bg-white border-r border-hairline flex flex-col">
        <div className="flex items-center gap-3 p-4">
          <Avatar name={user.name} size={36} />
          <h2 className="font-extrabold text-xl flex-1">Messages</h2>
          <button className="text-sm font-semibold text-brand" onClick={newConversation}>+ Nouveau</button>
          <button className="text-sm text-secondary" onClick={onLogout}>Quitter</button>
        </div>
        <div className="px-3">
          <input
            className="w-full rounded-xl bg-muted px-4 py-2.5 text-sm outline-none"
            placeholder="Rechercher"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {error && <p className="px-4 py-2 text-[13px] text-negative">{error}</p>}
        <div className="flex gap-2 p-3">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${f === filter ? 'bg-brand text-white' : 'bg-muted text-secondary'}`}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto border-t border-hairline">
          {shown.map((c) => (
            <Row key={c.id} c={c} last={live.messaging.lastMessage(c.id)} active={c.id === selected}
              onClick={() => {
                setSelected(c.id)
                // Le noyau refuse une conversation dont on n'est pas membre : l'erreur est visible.
                bridge.markRead(c.id).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lecture impossible'))
              }} />
          ))}
        </div>
      </aside>
      <main className="flex-1 min-w-0">
        {current ? (
          <ConversationView key={current.id} conv={current} bridge={bridge} />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-secondary">
            <p className="text-3xl font-extrabold text-brand">NGoma</p>
            <p>Sélectionnez une conversation</p>
          </div>
        )}
      </main>
    </div>
  )
}

function Row({ c, last, active, onClick }: { c: Conversation; last?: Message; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left border-b border-hairline ${active ? 'bg-brand-50' : 'hover:bg-page'}`}
    >
      <Avatar name={c.title} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center">
          <span className="font-semibold truncate flex-1">{c.pinned ? '📌 ' : ''}{c.title}</span>
          {last && <span className="text-xs text-secondary/70">{hour(last.time)}</span>}
        </div>
        <p className="text-[13px] text-secondary truncate">{last ? last.text || 'Pièce jointe' : 'Aucun message'}</p>
      </div>
      {c.muted && <span>🔕</span>}
      {c.unread > 0 && <span className="bg-brand text-white text-xs font-bold rounded-full px-2 py-0.5">{c.unread}</span>}
    </button>
  )
}
