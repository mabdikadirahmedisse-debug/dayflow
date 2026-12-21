import { confirmDialog } from './ui'
import { signOut, uploadPending } from '../lib/auth'
import { CLOUD } from '../lib/supabase'

/**
 * Sign-out with a choice for shared devices. Tries to upload pending changes first, and says plainly
 * if some could not be uploaded. Resolves true when the user signed out.
 */
export async function signOutFlow(): Promise<boolean> {
  const pending = await uploadPending()
  const body = <div className="space-y-2">
    {pending > 0 && <p className="text-amber-300" data-testid="signout-pending"><b>{pending} change{pending === 1 ? '' : 's'}</b> couldn’t be uploaded yet (you may be offline). Keep the data on this device and {pending === 1 ? 'it' : 'they'} will upload the next time you sign in here. Removing it now loses {pending === 1 ? 'that change' : 'those changes'}.</p>}
    {CLOUD
      ? <p>Everything else is safely in your account. On a shared or public computer, choose <b>Remove data from this device</b>.</p>
      : <p>Development mode: your data stays in this browser either way unless you remove it.</p>}
  </div>
  const v = await confirmDialog({ title: 'Sign out?', body, choices: [
    { label: 'Sign out', value: 'keep' },
    { label: pending ? `Remove data from this device (loses ${pending})` : 'Remove data from this device', value: 'wipe', danger: true },
  ] })
  if (!v) return false
  await signOut({ removeLocalData: v === 'wipe' })
  return true
}
