import { useEffect, useState } from 'react'
import { accountBridge, videoBridge, live } from '../lib/bridge'
import { Avatar, useBridge } from './Home'
import { PostMiniature } from './VideoFeed'

/** Mon profil (M1 SI, module 1) : modifier mon nom et ma description, voir mes vidéos, me déconnecter, supprimer mon compte. */
export default function Profile({ me, onLogout, onDeleted }: { me: number; onLogout: () => void; onDeleted: () => void }) {
  const user = useBridge(accountBridge, () => live.account.user(me))
  const posts = useBridge(videoBridge, () => (me > 0 ? live.video.userPosts(me) : []))
  const [name, setName] = useState(user?.name ?? '')
  const [bio, setBio] = useState(user?.bio ?? '')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = 'w-full rounded-xl border border-hairline px-4 py-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'

  // Le profil arrive de façon asynchrone : on remplit les champs dès qu'il est disponible.
  useEffect(() => {
    if (!user) return
    setName(user.name)
    setBio(user.bio ?? '')
  }, [user?.id, user?.name, user?.bio])

  async function save() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await accountBridge.updateProfile({ name, bio })
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement impossible')
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!window.confirm('Supprimer définitivement votre compte ?')) return
    try {
      await accountBridge.deleteAccount()
      onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Suppression impossible')
    }
  }

  if (!user) return null
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-xl mx-auto p-4 flex flex-col gap-4">
        <div className="bg-white rounded-3xl shadow-sm p-6 flex flex-col gap-3">
          <div className="flex items-center gap-4">
            <Avatar name={user.name} size={72} />
            <div>
              <h2 className="text-2xl font-extrabold">{user.name}</h2>
              <p className="text-sm text-secondary">{posts.length} vidéo{posts.length > 1 ? 's' : ''} publiée{posts.length > 1 ? 's' : ''}</p>
            </div>
          </div>
          <label className="text-sm font-semibold">Nom</label>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} />
          <label className="text-sm font-semibold">Description</label>
          <textarea className={input} rows={3} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Parlez de vous en quelques mots" />
          {error && <p className="text-sm text-negative">{error}</p>}
          <button disabled={busy} className="rounded-xl bg-brand hover:bg-brand-dark text-white font-semibold py-3 disabled:opacity-60" onClick={save}>
            {saved ? 'Enregistré ✓' : 'Enregistrer'}
          </button>
        </div>
        <div className="bg-white rounded-3xl shadow-sm p-6">
          <h3 className="font-bold mb-3">Mes vidéos</h3>
          {posts.length === 0 ? (
            <p className="text-sm text-secondary">Vous n'avez rien publié pour l'instant.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{posts.map((p) => <PostMiniature key={p.id} post={p} />)}</div>
          )}
        </div>
        <div className="bg-white rounded-3xl shadow-sm p-6 flex flex-col gap-3">
          <button className="rounded-xl border border-hairline py-3 font-semibold" onClick={onLogout}>Se déconnecter</button>
          <button className="rounded-xl text-negative border border-negative/30 py-3 font-semibold" onClick={remove}>Supprimer mon compte</button>
        </div>
      </div>
    </div>
  )
}
