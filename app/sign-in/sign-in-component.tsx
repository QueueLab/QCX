'use client'

import { useSignIn, useUser } from '@clerk/nextjs'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FcGoogle } from 'react-icons/fc'
import Image from 'next/image'

const cities = [
  { name: 'San Francisco', x: 162, y: 242, label: 'SAN FRANCISCO' },
  { name: 'New York', x: 330, y: 213, label: 'NEW YORK' },
  { name: 'London', x: 582, y: 170, label: 'LONDON' },
  { name: 'Cape Town', x: 642, y: 434, label: 'CAPE TOWN' },
  { name: 'Singapore', x: 912, y: 350, label: 'SINGAPORE' },
  { name: 'Tokyo', x: 1020, y: 224, label: 'TOKYO' },
]

export default function SignInComponent() {
  const { signIn } = useSignIn()
  const { isSignedIn, isLoaded: isUserLoaded } = useUser()
  const isSignInLoaded = !!signIn
  const router = useRouter()
  const searchParams = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  // Get redirect url from search params, default to '/'
  const redirectUrl = searchParams?.get('redirect_url') || '/'

  useEffect(() => {
    if (isUserLoaded && isSignedIn) {
      router.push(redirectUrl)
    }
  }, [isUserLoaded, isSignedIn, router, redirectUrl])

  if (!isSignInLoaded || !isUserLoaded) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#07111d] text-white">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-cyan-300 border-t-transparent" />
      </div>
    )
  }

  const handleGoogleSignIn = async () => {
    setIsLoading(true)
    setError(null)
    try {
      await signIn.sso({
        strategy: 'oauth_google',
        redirectCallbackUrl: '/sso-callback',
        redirectUrl,
      })
    } catch (err: any) {
      console.error('Google Sign-In Error:', err)
      setError(err?.message || 'An error occurred during Google sign-in.')
      setIsLoading(false)
    }
  }

  return (
    <main className="qcx-signin relative flex min-h-[100svh] w-full items-center justify-center overflow-hidden bg-[#07111d] px-5 py-12 text-white">
      <div className="qcx-map-wash pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <svg className="qcx-world-map absolute left-1/2 top-1/2 h-auto w-[min(1160px,120vw)] -translate-x-1/2 -translate-y-1/2" viewBox="0 0 1200 620" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="map-dots" width="8" height="8" patternUnits="userSpaceOnUse">
              <circle cx="1.4" cy="1.4" r="1.15" fill="#75d9e8" />
            </pattern>
            <linearGradient id="land-glow" x1="600" y1="40" x2="600" y2="580" gradientUnits="userSpaceOnUse">
              <stop stopColor="#a5eaf0" stopOpacity=".9" />
              <stop offset="1" stopColor="#5e9caf" stopOpacity=".34" />
            </linearGradient>
            <linearGradient id="route-glow" x1="160" y1="200" x2="1040" y2="410" gradientUnits="userSpaceOnUse">
              <stop stopColor="#56d7e8" />
              <stop offset=".52" stopColor="#83f4d1" />
              <stop offset="1" stopColor="#59a9ff" />
            </linearGradient>
            <mask id="continents-mask">
              <rect width="1200" height="620" fill="black" />
              <g fill="white">
                <path d="M83 170 109 143 151 132 179 110 221 117 240 138 277 144 296 168 281 190 295 210 270 224 264 251 241 266 231 298 209 311 204 339 181 356 172 390 152 411 137 389 139 359 119 337 124 308 107 287 111 256 92 234 105 211 83 192ZM246 278 270 291 285 321 276 352 294 376 286 413 268 451 254 486 232 523 218 504 222 468 204 439 215 406 207 378 225 349 221 323Z" />
                <path d="m454 163 26-26 38-6 24-22 35 7 18 19 28 6 11 21-20 15-29-5-10 18-36 4-18 20-38-9-14 13-22-14-15-22ZM509 223l25-11 26 15 16 28-10 39 20 37-8 45-27 35-8 44-24 41-20-14 3-44-18-37 8-36-18-32 10-33-14-39 18-28ZM605 145l25-27 38 1 25-16 38 12 28-6 38 18 35 5 16 19 44 4 24 25-16 18-46-6-21 15-36-15-16 16-37-9-28 15-27-13-20 13-24-18-26-2-10-22-31-8ZM754 290l33-17 39 10 29 26-11 30-36 13-24-14-29 7-19-25ZM920 383l35-11 35 10 12 22-25 14-36-4-25-14Z" />
              </g>
            </mask>
          </defs>
          <rect width="1200" height="620" fill="url(#map-dots)" mask="url(#continents-mask)" opacity=".64" />
          <g mask="url(#continents-mask)" opacity=".2" stroke="#c1f6f5" strokeWidth="1">
            <path d="M0 170H1200M0 310H1200M0 450H1200" />
            <path d="M300 0V620M600 0V620M900 0V620" />
          </g>
          <g className="qcx-routes" stroke="url(#route-glow)" strokeWidth="2" strokeDasharray="5 8" opacity=".85">
            <path d="M162 242Q300 105 330 213" />
            <path d="M330 213Q447 78 582 170" />
            <path d="M582 170Q742 50 1020 224" />
            <path d="M582 170Q627 330 642 434" />
            <path d="M330 213Q620 80 1020 224" opacity=".6" />
          </g>
          <g className="qcx-map-cities">
            {cities.map((city) => (
              <g key={city.name} transform={`translate(${city.x} ${city.y})`}>
                <circle r="6" fill="#e9ffff" stroke="#62e8e7" strokeWidth="3" />
                <text className="qcx-city-label" y="-13" textAnchor="middle">{city.label}</text>
              </g>
            ))}
          </g>
        </svg>
      </div>

      <div className="qcx-signin-content relative z-10 flex w-full max-w-[420px] flex-col items-center">
        <div className="mb-5 flex items-center gap-2.5">
          <Image src="/images/logo.svg" alt="QCX Logo" width={34} height={34} className="h-8 w-auto" priority />
          <span className="text-[21px] font-semibold tracking-[0.28em] text-white">QCX</span>
        </div>
        <section className="qcx-signin-card w-full rounded-[22px] border border-white/15 px-7 py-8 sm:px-9 sm:py-9" aria-labelledby="signin-title">
          <div className="mb-7 text-center">
            <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.27em] text-cyan-200/80">Your world, in context</p>
            <h1 id="signin-title" className="text-[27px] font-semibold tracking-tight text-white">Welcome to QCX</h1>
            <p className="mx-auto mt-2 max-w-[300px] text-sm leading-6 text-slate-300">Sign in to explore the map, ask spatial questions, and pick up where you left off.</p>
          </div>
          {error && <div className="mb-4 rounded-lg border border-red-300/20 bg-red-400/10 p-3 text-center text-sm text-red-100" role="alert">{error}</div>}
          <Button
            variant="outline"
            type="button"
            className="h-[52px] w-full justify-center gap-3 rounded-xl border-white/15 bg-white text-[15px] font-medium text-slate-900 shadow-sm transition hover:border-white hover:bg-slate-100 disabled:opacity-70"
            onClick={handleGoogleSignIn}
            disabled={isLoading}
          >
            {isLoading ? <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-500 border-t-transparent" /> : <FcGoogle className="h-5 w-5" />}
            <span>{isLoading ? 'Connecting to Google…' : 'Continue with Google'}</span>
          </Button>
          <p className="mt-5 text-center text-xs leading-5 text-slate-400">Secure sign-in · You’ll return to QCX automatically</p>
        </section>
        <p className="mt-6 text-[10px] font-medium uppercase tracking-[0.22em] text-slate-400/80">A clearer view of our connected world</p>
      </div>

      <style jsx global>{`
        .qcx-signin { isolation: isolate; }
        .qcx-map-wash { background: radial-gradient(ellipse at 50% 48%, rgba(18, 62, 79, .28), transparent 62%), linear-gradient(180deg, rgba(4, 13, 24, .3), rgba(4, 13, 24, .66)); }
        .qcx-world-map { opacity: .79; }
        .qcx-signin-card { background: linear-gradient(145deg, rgba(14, 30, 44, .88), rgba(8, 20, 33, .82)); box-shadow: 0 32px 100px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.07); backdrop-filter: blur(18px); }
        .qcx-city-label { fill: rgba(210, 237, 241, .72); font: 500 10px ui-sans-serif, system-ui, sans-serif; letter-spacing: 1.8px; }
        .qcx-routes { animation: qcx-route-breathe 7s ease-in-out infinite alternate; }
        @keyframes qcx-route-breathe { from { opacity: .45; } to { opacity: .95; } }
        @media (max-width: 640px) { .qcx-world-map { width: 185vw; max-width: none; opacity: .56; } .qcx-signin-card { background: rgba(9, 22, 35, .9); } }
        @media (prefers-reduced-motion: reduce) { .qcx-routes { animation: none; } }
      `}</style>
    </main>
  )
}
