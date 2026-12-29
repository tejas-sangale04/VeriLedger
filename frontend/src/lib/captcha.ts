type Turnstile = {
  render(element: HTMLElement, options: {
    sitekey: string
    action: string
    size: 'flexible'
    callback: (token: string) => void
    'error-callback': () => void
    'expired-callback': () => void
  }): string
  remove(id: string): void
}

let loading: Promise<Turnstile> | undefined
const unavailable = 'Could not load human verification. Check your connection and try again.'

function loadWidget() {
  if (!loading) {
    loading = new Promise<Turnstile>((resolve, reject) => {
      const script = document.createElement('script')
      const fail = () => {
        window.clearTimeout(timeout)
        script.remove()
        loading = undefined
        reject(new Error(unavailable))
      }
      const timeout = window.setTimeout(fail, 15000)
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onerror = fail
      script.onload = () => {
        window.clearTimeout(timeout)
        const api = (window as Window & { turnstile?: Turnstile }).turnstile
        if (api) resolve(api)
        else fail()
      }
      document.head.append(script)
    })
  }
  return loading
}

// Each request, including a resend, needs a fresh single-use token.
export async function humanCheck(action: 'signup' | 'forgot-password') {
  const base = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')
  const response = await fetch(base + '/otp/captcha?purpose=' + action, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    throw new Error(result?.error?.message || unavailable)
  }
  const { site_key } = await response.json()
  const api = await loadWidget()
  const dialog = document.createElement('dialog')
  dialog.className = 'm-auto w-[min(94vw,360px)] rounded-xl bg-card p-5 text-card-foreground shadow-xl backdrop:bg-black/40'
  dialog.setAttribute('aria-label', 'Human verification')
  const title = document.createElement('h2')
  title.textContent = 'Verify you are human'
  title.className = 'mb-4 font-semibold'
  const widget = document.createElement('div')
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'mt-4 rounded-md border px-3 py-2 text-sm'
  cancel.textContent = 'Cancel'
  dialog.append(title, widget, cancel)
  document.body.append(dialog)
  let id: string | undefined
  let timeout: number | undefined
  try {
    dialog.showModal()
    return await new Promise<string>((resolve, reject) => {
      const stop = () => reject(new Error('Verification cancelled.'))
      const fail = () => reject(new Error('Verification failed or expired. Please try again.'))
      cancel.onclick = stop
      dialog.oncancel = stop
      timeout = window.setTimeout(fail, 240000)
      id = api.render(widget, {
        sitekey: site_key, action, size: 'flexible', callback: resolve,
        'error-callback': fail, 'expired-callback': fail,
      })
    })
  } finally {
    window.clearTimeout(timeout)
    dialog.close()
    dialog.remove()
    if (id) api.remove(id)
  }
}
