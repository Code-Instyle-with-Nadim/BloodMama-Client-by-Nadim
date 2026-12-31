"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Users, Shield, TrendingUp, UsersOff, UsersX, UsersCheck, UserPlus, Wrench } from "lucide-react"

export default function AdminDashboardStats() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [stats, setStats] = useState({
    totalDonors: 0,
    activeDonors: 0,
    pendingRequests: 0,
    fulfilledRequests: 0,
  })

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  // Verify admin role
  if (session.user.role !== "admin") {
    toast.error("Access denied. Admin role required.")
    const router = useRouter()
    router.push("/")
    return null
  }

  useEffect(() => {
    withLoading(
      apiService.getDonationRequests({}).then((result) => {
        if (!result.error && result.data) {
          const total = result.data.length
          const active = result.data.filter(
            (r: any) => r.status !== "completed" && r.status !== "cancelled"
          ).length
          const pending = result.data.filter(
            (r: any) => r.status === "pending"
          ).length
          const fulfilled = result.data.filter(
            (r: any) => r.status === "fulfilled" || r.status === "completed"
          ).length

          setStats({
            totalDonors: /* would fetch from users */ 1245,
            activeDonors: /* would fetch from users */ 987,
            pendingRequests: pending,
            fulfilledRequests: fulfilled,
          })
        }
      })
    )
  }, [session, withLoading])

  if (isLoading || loading) {
    return (
      <div className="min-h-[300px] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Statistics...</p>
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
        <p className="text-foreground">Please sign in</p>
      </div>
    )
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Shield className="size-5 text-primary" />
              <span className="text-xl font-semibold">Admin Dashboard</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                Welcome, {session.user.name || "Admin"}
              </span>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            Manage the BloodMama community
          </p>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-primary">1,245</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Total Donors</div>
          </div>
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-emerald-400">987</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Active Donors</div>
          </div>
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-primary">247</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Pending Requests</div>
          </div>
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur">
            <div className="text-3xl font-semibold text-amber-400">1,532</div>
            <div className="text-sm text-muted-foreground uppercase tracking-wider">Fulfilled Requests</div>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
          <div>
            <Link
              href="/dashboard/admin/users"
              className="group flex flex-col items-center rounded-xl bg-primary py-4 px-3 text-center transition-all hover:brightness-110 focus-visible:ring-3 focus-visible:ring-primary/35"
            >
              <Users className="size-6 mb-2 text-primary" />
              <span className="text-sm text-primary">Manage Users</span>
            </Link>
          </div>
          <div>
            <Link
              href="/dashboard/admin/requests"
              className="group flex flex-col items-center rounded-xl border border-border py-4 px-3 text-center transition-all hover:border-primary/30 focus-visible:ring-3 focus-visible:ring-primary/35"
            >
              <Calendar className="size-6 text-primary mb-2" />
              <span className="text-sm text-primary">Requests</span>
            </Link>
          </div>
          <div>
            <Link
              href="/dashboard/admin/transactions"
              className="group flex flex-col items-center rounded-xl border border-primary py-4 px-3 text-center transition-all hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-primary/35"
            >
              <TrendingUp className="size-6 text-primary mb-2" />
              <span className="text-sm text-primary">Transactions</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}