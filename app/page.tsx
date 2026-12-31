"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { authClient } from "@/lib/auth-client"
import { useApiService } from "@/lib/api-services"
import { Heart, Calendar, Shield, TrendingUp } from "lucide-react"

export default function HomePage() {
  const { data: session, isLoading: authIsLoading, error: authError } = authClient.useSession()
  const { withLoading, error, loading } = useApiService()

  const [donationRequests, setDonationRequests] = useState([])
  const [trustStats, setTrustStats] = useState({
    units: "10k+",
    rating: "4.8/5",
    lives: "3",
    retention: "95%",
  })

  // Fetch donation requests for showcase
  useEffect(() => {
    if (authIsLoading || authError) return
    withLoading(
      apiService.getDonationRequests({ status: "available" }).then(
        (result) => {
          if (!result.error && result.data) {
            setDonationRequests(result.data.slice(0, 3))
          }
        }
      )
    )
  }, [withLoading, authIsLoading])

  if (authIsLoading || loading) {
    return (
      <div className="min-h-svh flex flex-col items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg text-foreground">Loading BloodMama...</p>
      </div>
    )
  }

  if (authError) {
    return (
      <div className="p-6 bg-red-50 border-l-4 border-red-500 rounded-md">
        <p className="text-red-600">{authError.message || authError.message}</p>
      </div>
    )
  }

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  return (
    <section className="relative min-h-svh bg-background text-foreground">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(80%_58%_at_50%_0%,#e2e8f0_0%,rgba(248,250,252,0)_68%)] dark:bg-[radial-gradient(80%_58%_at_50%_0%,#0f172a_0%,rgba(15,23,42,0)_68%)]"></div>

      <div className="relative grid min-h-svh grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 pt-12">
        <div className="col-span-1 sm:col-span-2 lg:col-span-3">
          <div className="max-w-2xl mx-auto">
            <h1 className="display-title text-3xl sm:text-4xl font-semibold tracking-[-0.045em] mb-4">
              Save Lives
              <span className="text-primary">with Every Donation</span>
            </h1>
            <p className="text-lg text-muted-foreground leading-relaxed mb-8 max-w-2xl">
              Join the BloodMama community to donate blood, track donation history,
              and save lives. Your donation can help up to three patients in need.
            </p>

            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
                <div className="text-3xl font-semibold text-primary">10k+</div>
                <div className="text-sm text-muted-foreground uppercase tracking-wider">Units Collected</div>
              </div>
              <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
                <div className="text-3xl font-semibold text-emerald-400">4.8/5</div>
                <div className="text-sm text-muted-foreground uppercase tracking-wider">Donor Satisfaction</div>
              </div>
              <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
                <div className="text-3xl font-semibold text-amber-400">3</div>
                <div className="text-sm text-muted-foreground uppercase tracking-wider">Lives Saved</div>
              </div>
              <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
                <div className="text-3xl font-semibold text-purple-400">95%</div>
                <div className="text-sm text-muted-foreground uppercase tracking-wider">Retention Rate</div>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Link
                href="/donate"
                className="group inline-flex h-14 items-center justify-center gap-3 rounded-xl bg-primary text-white shadow-[0_4px_12px_-2px_rgba(185,28,28,0.9)] transition-all hover:brightness-110 hover:shadow-[0_20px_38px_-16px_rgba(185,28,28,0.8)] focus-visible:ring-3 focus-visible:ring-primary/35"
              >
                <Heart className="size-5" />
                <span>Donate Blood</span>
              </Link>
              <Link
                href="/find-blood"
                className="group inline-flex h-14 items-center justify-center gap-3 rounded-xl border border-primary text-primary shadow-[0_4px_12px_-2px_rgba(185,28,28,0.2)] transition-all hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-primary/35"
              >
                <Calendar className="size-5" />
                <span>Find Blood</span>
              </Link>
            </div>
          </div>
        </div>

        <div className="col-span-1 sm:col-span-2 lg:col-span-1 flex items-center justify-center lg:justify-end">
          <div className="relative w-64 h-64 rounded-3xl overflow-hidden bg-gradient-to-br from-primary/10 to-transparent">
            <div className="absolute inset-0 flex items-center justify-center">
              <Calendar className="size-48 text-primary/30 animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      <section className="border-y border-border/70 bg-card/55 backdrop-blur">
        <div className="page-shell grid grid-cols-2 divide-x divide-border/70 md:grid-cols-4">
          <div>
            <span className="font-display text-2xl font-semibold tracking-[-0.04em]">10k+</span>
            <span className="text-[10.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">Units Collected</span>
          </div>
          <div>
            <span className="font-display text-2xl font-semibold tracking-[-0.04em]">4.8/5</span>
            <span className="text-[10.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">Donor Satisfaction</span>
          </div>
          <div>
            <span className="font-display text-2xl font-semibold tracking-[-0.04em]">3</span>
            <span className="text-[10.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">Lives Saved</span>
          </div>
          <div>
            <span className="font-display text-2xl font-semibold tracking-[-0.04em]">95%</span>
            <span className="text-[10.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">Retention Rate</span>
          </div>
        </section>
      </section>
    </section>
  )
}