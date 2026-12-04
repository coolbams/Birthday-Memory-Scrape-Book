import { MotionConfig } from 'motion/react'
import { useEffect, useState } from 'react'
import {
  ApiError,
  fetchBirthday,
  fetchContributions,
  fetchHostSession,
  fetchSession,
  logoutSession,
  uploadContribution,
} from './api/client'
import { AccessCodeDialog } from './components/AccessCodeDialog'
import { AdminPage } from './components/AdminPage'
import { CelebrationSection } from './components/CelebrationSection'
import { HostPage } from './components/HostPage'
import { UploadSection } from './components/UploadSection'
import type {
  AccessStatus,
  BirthdayInfo,
  MemoryContribution,
  MemoryUploadPayload,
  SessionStatus,
} from './types/memory'

const DEFAULT_BIRTHDAY: BirthdayInfo = {
  id: '1',
  title: 'Happy Birthday',
  honoreeName: 'Maya',
  birthdayDate: '2026-12-03',
}

function getInitialMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function getCurrentRoute(): 'wall' | 'host' | 'admin' {
  if (typeof window === 'undefined') return 'wall'
  const normalized = window.location.pathname.replace(/\/+$/, '') || '/'
  if (normalized === '/bd-admin') return 'admin'
  if (normalized === '/host') return 'host'
  return 'wall'
}

async function fetchInitialBundle() {
  const [birthdayData, contributionsData, sessionData, hostSessionData] = await Promise.all([
    fetchBirthday(),
    fetchContributions(),
    fetchSession(),
    fetchHostSession().catch(() => ({ authenticated: false, expiresAt: null })),
  ])
  return { birthdayData, contributionsData, sessionData, hostSessionData }
}

export function App() {
  const [route] = useState<'wall' | 'host' | 'admin'>(getCurrentRoute)
  const [animationsEnabled, setAnimationsEnabled] = useState(getInitialMotionPreference)
  const [birthday, setBirthday] = useState<BirthdayInfo>(DEFAULT_BIRTHDAY)
  const [memories, setMemories] = useState<MemoryContribution[]>([])
  const [isLoadingMemories, setIsLoadingMemories] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [accessStatus, setAccessStatus] = useState<AccessStatus>('locked')
  const [isHost, setIsHost] = useState(false)
  const [isAccessDialogOpen, setIsAccessDialogOpen] = useState(false)

  useEffect(() => {
    let mounted = true

    if (route === 'admin') {
      return () => {
        mounted = false
      }
    }

    if (route === 'host') {
      fetchBirthday()
        .then((birthdayData) => {
          if (mounted) setBirthday(birthdayData)
        })
        .catch(() => {
          // Keep default celebration details if offline
        })
      return () => {
        mounted = false
      }
    }

    fetchInitialBundle()
      .then(({ birthdayData, contributionsData, sessionData, hostSessionData }) => {
        if (!mounted) return
        setBirthday(birthdayData)
        setMemories(contributionsData)
        setAccessStatus(sessionData.authenticated ? 'verified' : 'locked')
        setIsHost(hostSessionData.authenticated)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!mounted) return
        setLoadError(
          error instanceof Error ? error.message : 'Unable to reach the scrapbook server.'
        )
      })
      .finally(() => {
        if (mounted) {
          setIsLoadingMemories(false)
        }
      })
    return () => {
      mounted = false
    }
  }, [route])

  const handleRetryLoad = () => {
    setIsLoadingMemories(true)
    setLoadError(null)
    fetchInitialBundle()
      .then(({ birthdayData, contributionsData, sessionData, hostSessionData }) => {
        setBirthday(birthdayData)
        setMemories(contributionsData)
        setAccessStatus(sessionData.authenticated ? 'verified' : 'locked')
        setIsHost(hostSessionData.authenticated)
      })
      .catch((error: unknown) => {
        setLoadError(
          error instanceof Error ? error.message : 'Unable to reach the scrapbook server.'
        )
      })
      .finally(() => {
        setIsLoadingMemories(false)
      })
  }

  const handleVerified = (session: SessionStatus) => {
    if (session.authenticated) {
      setAccessStatus('verified')
    }
  }

  const handleSignOut = async () => {
    await logoutSession()
    setAccessStatus('locked')
  }

  const effectiveAccessStatus: AccessStatus =
    isHost || accessStatus === 'verified' ? 'verified' : 'locked'

  const handleSubmitMemory = async (payload: MemoryUploadPayload) => {
    try {
      const created = await uploadContribution({
        file: payload.file,
        wish: payload.wish,
        contributorName: payload.contributorName,
      })
      setMemories((prev) => [created, ...prev])
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAccessStatus('locked')
        setIsHost(false)
        setIsAccessDialogOpen(true)
      }
      throw error
    }
  }

  if (route === 'admin') {
    return (
      <MotionConfig reducedMotion={animationsEnabled ? 'user' : 'always'}>
        <AdminPage />
      </MotionConfig>
    )
  }

  if (route === 'host') {
    return (
      <MotionConfig reducedMotion={animationsEnabled ? 'user' : 'always'}>
        <HostPage birthday={birthday} />
      </MotionConfig>
    )
  }

  return (
    <MotionConfig reducedMotion={animationsEnabled ? 'user' : 'always'}>
      <div className="min-h-[100svh] w-full bg-cream text-espresso">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-chocolate focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-paper focus:outline-none focus:ring-2 focus:ring-espresso"
        >
          Skip to content
        </a>

        <main id="main-content" className="w-full">
          <CelebrationSection
            birthday={birthday}
            memories={memories}
            animationsEnabled={animationsEnabled}
            onToggleAnimations={() => setAnimationsEnabled((prev) => !prev)}
            accessStatus={effectiveAccessStatus}
            isHost={isHost}
            onOpenAccessDialog={() => setIsAccessDialogOpen(true)}
            isLoadingMemories={isLoadingMemories}
            loadError={loadError}
            onRetryLoad={handleRetryLoad}
          />
          <UploadSection
            accessStatus={effectiveAccessStatus}
            isHost={isHost}
            onOpenAccessDialog={() => setIsAccessDialogOpen(true)}
            onSignOut={handleSignOut}
            onSubmitMemory={handleSubmitMemory}
          />
        </main>

        <AccessCodeDialog
          isOpen={isAccessDialogOpen}
          onClose={() => setIsAccessDialogOpen(false)}
          onVerified={handleVerified}
        />
      </div>
    </MotionConfig>
  )
}

export default App
