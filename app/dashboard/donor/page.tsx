"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Calendar, Heart, Shield, TrendingUp, Users, Clock } from "lucide-react"

export default function DonorDashboardHome() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [requests, setRequests] = useState([])
  const [stats, setStats] = useState({
    pending: 0,
    available: 0,
    total: 0,
    savedLives: 0,
  })

  useEffect(() => {
    if (!session?.user) {
      // redirect to sign in
      const router = useRouter()
      router.push("/sign-in?redirect=/dashboard/donor")
      return
    }

    withLoading(
      apiService.getDonationRequests({}).then((result) => {
        if (!result.error && result.data) {
          setRequests(result.data)
          // Update stats
          const pending = result.data.filter(
            (r: any) => r.status === "pending"
          ).length
          const available = result.data.filter(
            (r: any) => r.status === "available"
          ).length
          setStats({
            pending,
            available,
            total: result.data.length,
            savedLives: Math.floor(available * 3),
          })
        }
      })
    )
  }, [session, withLoading])

  if (isLoading || loading) {
    return (
      <div className="min-h-svh flex flex-col items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Dashboard...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6 bg-red-50 border-l-4 border-red-500 rounded-md mb-6">
        <p className="text-red-600">{error}</p>
      </div>
    )
  }

  if (!session?.user) {
    return (
      <div className="min-h-svh flex items-center justify-center">
        <p className="text-foreground">Please sign in to view your dashboard</p>
      </div>
    )
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Heart className="size-5 text-primary" />
              <span className="text-xl font-semibold">BloodMama Dashboard</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                Welcome, {session.user.name || "Donor"}
              </span>
            </div>
          </div>

          <p className="text-muted-foreground text-sm">
            Track your donation requests and save lives
          </p>
        </header>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-primary">{stats.pending}</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Pending Requests</div>
          </div>
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-emerald-400">{stats.available}</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Available Now</div>
          </div>
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-primary">{stats.total}</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Total Requests</div>
          </div>
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-amber-400">{stats.savedLives}</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Lives Saved</div>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <h3 className="text-lg font-medium mb-4">Recent Donation Requests</h3>
            {requests.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No donation requests yet. <Link href="/donate" className="text-primary hover:underline">Create your first request</Link>.
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {requests.slice(0, 5).map((req: any) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-xl bg-background border border-border/50 backdrop-blur transition-colors hover:border-primary/30"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid size-6 place-items-center rounded-full bg-primary/10 text-primary">
                        {req.bloodType}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-foreground truncate">
                          {req.donorName} needs {req.unitsRequested} unit(s)
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {req.hospital} · {req.urgency} urgency
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-lg font-medium mb-4">Quick Actions</h3>
            <div className="space-y-3">
              <Link
                href="/donate"
                className="group flex items-center justify-between rounded-xl bg-primary py-3 px-5 text-white transition-all hover:brightness-110 focus-visible:ring-3 focus-visible:ring-primary/35"
              >
                <span>Create New Request</span>
                <ArrowRight className="size-3 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/find-blood"
                className="group flex items-center justify-between rounded-xl border border-border py-3 px-5 text-foreground transition-all hover:border-primary/30 focus-visible:ring-3 focus-visible:ring-primary/35"
              >
                <span>Find Blood</span>
                <ArrowRight className="size-3 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}