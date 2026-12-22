import { useEffect, useRef, useState, type FormEvent } from 'react'
import jsQR from 'jsqr'
import { CODE_LENGTH } from '../../../shared/types.ts'
import { codeFrom } from '../code.ts'
import { Sheet } from '../ui.tsx'

export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState('Point your camera at the QR code on the host’s screen.')
  const [camera, setCamera] = useState(true)
  const [typed, setTyped] = useState('')
  const found = useRef(onCode)
  found.current = onCode

  useEffect(() => {
    let stream: MediaStream | undefined, timer: ReturnType<typeof setInterval>, stopped = false
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })!

    const look = () => {
      const { videoWidth: w, videoHeight: h } = video.current ?? { videoWidth: 0, videoHeight: 0 }
      if (!w) return
      const scale = Math.min(1, 640 / Math.max(w, h))
      canvas.width = w * scale
      canvas.height = h * scale
      context.drawImage(video.current!, 0, 0, canvas.width, canvas.height)
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
      const result = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })
      if (!result?.data) return
      const code = codeFrom(result.data)
      if (!code) { setMessage('That QR code isn’t a Maximising Magic game.'); return }
      clearInterval(timer)
      found.current(code)
    }

    const begin = async () => {
      try {
        // Undefined when the page is not on https.
        if (!navigator.mediaDevices) throw new Error('No camera access')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return }
        video.current!.srcObject = stream
        await video.current!.play()
        timer = setInterval(look, 150)
      } catch {
        if (stopped) return
        setCamera(false)
        setMessage('The camera isn’t available. Allow it in your settings, or type the code under the QR code.')
      }
    }
    void begin()
    return () => { stopped = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  const submit = (event: FormEvent) => { event.preventDefault(); onCode(typed.trim().toUpperCase()) }

  return (
    <Sheet title="Join a game" onClose={onClose}>
      {camera && <video ref={video} className="camera" muted playsInline />}
      <p role="status">{message}</p>
      <form onSubmit={submit} className="inline">
        <label>Or type the code
          <input id="code" className="code-input" value={typed} onChange={(e) => setTyped(e.target.value)}
            minLength={CODE_LENGTH} maxLength={CODE_LENGTH} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} required />
        </label>
        <button>Join</button>
      </form>
    </Sheet>
  )
}
