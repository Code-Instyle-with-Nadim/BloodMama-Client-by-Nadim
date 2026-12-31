"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Users, Calendar, Shield, TrendingUp, Clock, Check, Menu } from "lucide-react"

export default function VolunteerDashboard() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [requests, setRequests] = useState([])
  const [filter, setFilter] = useState("all")
  const [stats, setStats] = useState({
    totalRequests: 0,
    pending: 0,
    matched: 0,
    fulfilled: 0,
  })

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  // Verify volunteer role
  if (session.user.role !== "volunteer") {
    toast.error("Access denied. Volunteer role required.")
    const router = useRouter()
    router.push("/")
    return null
  }

  useEffect(() => {
    withLoading(
      apiService.getBloodRequests({}).then((result) => {
        if (!result.error && result.data) {
          setRequests(result.data)
          // Update stats
          const total = result.data.length
          const pending = result.data.filter(
            (r: any) => r.status === "pending"
          ).length
          const matched = result.data.filter(
            (r: any) => r.status === "matched"
          ).length
          const fulfilled = result.data.filter(
            (r: any) => r.status === "fulfilled" || r.status === "completed"
          ).length

          setStats({
            totalRequests: total,
            pending,
            matched,
            fulfilled,
          })
        }
      })
    )
  }, [session, withLoading])

  const filteredRequests = filter === "all"
    ? requests
    : requests.filter((r: any) => r.status === filter)

  const statusFilters = [
    { value: "all", label: "All", count: requests.length },
    { value: "pending", label: "Pending", count: requests.filter((r: any) => r.status === "pending").length },
    { value: "matched", label: "Matched", count: requests.filter((r: any) => r.status === "matched").length },
    { value: "fulfilled", label: "Fulfilled", count: requests.filter((r: any) => r.status === "fulfilled").length },
  ]

  if (isLoading || loading) {
    return (
      <div className="min-h-[300px] flex items-center justify-center">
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
              <Users className="size-5 text-primary" />
              <span className="text-xl font-semibold">Volunteer Dashboard</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                {session.user.name || "Volunteer"}
              </span>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            Manage blood donation requests
          </p>
        </header>

        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="p-4 rounded-xl bg-primary/10 border border-primary/20">
            <div className="text-2xl font-semibold text-primary">{stats.totalRequests}</div>
            <div className="text-xs text-muted-foreground uppercase tracking-wider">Total Requests</div>
          </div>
          <div className="p-4 rounded-xl bg-primary/10 border border-primary/20">
            <div className="text-2xl font-semibold text-primary">{stats.pending}</div>
            <div className="text-xs text-muted-foreground uppercase tracking-wider">Pending</div>
          </div>
          <div className="p-4 rounded-xl bg-emerald-100 border border-emerald-200">
            <div className="text-2xl font-semibold text-emerald-600">{stats.matched}</div>
            <div className="text-xs text-muted-foreground uppercase tracking-wider">Matched</div>
          </div>
          <div className="p-4 rounded-xl bg-emerald-100 border border-emerald-200">
            <div className="text-2xl font-semibold text-emerald-600">{stats.fulfilled}</div>
            <div className="text-xs text-muted-foreground uppercase tracking-wider">Fulfilled</div>
          </div>
        </div>

        {/* Filter and Requests */}
        <div className="mb-6">
          <div className="flex gap-2">
            {statusFilters.map((item) => (
              <button
                key={item.value}
                type="button"
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition-all",
                  filter === item.value
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground/70 hover:bg-muted hover:text-foreground",
                  "data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                )}
                onClick={() => setFilter(item.value)}
              >
                {item.label} <span className="text-[0.7em]">{item.count}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Requests Table - Volunteers can see and update status */}
        <div className="overflow-x-auto rounded-xl bg-card border border-border/50 backdrop-blur">
          <table className="w-full min-w-max">
            <thead>
              <tr className="border-b border-border/50">
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Patient</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Blood Type</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Units</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Hospital</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Urgency</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Status</th>
                <th className="text-right text-xs font-medium text-foreground/60 px-6 py-3">Update</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-muted-foreground">
                    No requests found
                  </td>
                </tr>
              ) : filteredRequests.map((req: any) => (
                <tr key={req.id} className="border-b border-border/50 hover:bg-background">
                  <td className="px-6 py-4 font-medium">
                    {req.patientName}
                  </td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-1 rounded text-xs font-medium bg-primary/10 text-primary">
                      {req.bloodType}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    {req.unitsNeeded}
                  </td>
                  <td className="px-6 py-4">
                    {req.hospital}
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-1 rounded text-xs font-medium",
                      req.urgency === "critical"
                        ? "bg-red-100 text-red-600"
                        : req.urgency === "high"
                          ? "bg-orange-100 text-orange-600"
                          : req.urgency === "medium"
                            ? "bg-amber-100 text-amber-600"
                            : "bg-green-100 text-green-600"
                    )}>
                      {req.urgency}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-1 rounded text-xs font-medium",
      req.status === "pending"
        ? "bg-primary/10 text-primary"
        : req.status === "matched"
          ? "bg-emerald-100 text-emerald-600"
          : req.status === "fulfilled"
            ? "bg-green-100 text-green-600"
            : "bg-red-100 text-red-600"
    )}>
      {req.status}
    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {/* Volunteers can only update status, not create/delete */}
                    <select
                      className="rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                      onChange={(e) => {
                        const newStatus = e.target.value as
                          | "pending"
                          | "matched"
                          | "fulfilled"
                          | "cancelled"
                        withLoading(
                          apiService.updateBloodRequestStatus(req.id, newStatus).then(
                            (result) => {
                              if (!result.error) {
                                toast.success(`Request status updated to ${newStatus}`)
                              }
                            }
                          )
                        )()
                      }}
                    >
                      <option value="pending">Pending</option>
                      <option value="matched">Matched</option>
                      <option value="fulfilled">Fulfilled</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* No requests state */}
        {filteredRequests.length === 0 && !isLoading && !error && (
          <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur text-center">
            <div className="text-4xl mb-4">🏥</div>
            <h3 className="text-lg font-medium">No requests found</h3>
            <p className="text-muted-foreground">
              No blood requests match your criteria.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}